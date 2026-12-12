import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity,
    Image, ScrollView, TextInput, StatusBar, Alert, ActivityIndicator,
    FlatList, Dimensions, Modal
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { ArrowLeft, Trash2, Tag as TagIcon, Minus, Plus, MapPin, Banknote, Smartphone, Truck, Store, X } from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import ThumbImage from '../components/ThumbImage';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { useStore } from '../contexts/StoreContext';
import { isStoreOpen } from '../utils/storeStatus';
import { formatOrderNumber } from '../utils/storeCode';
import PhonePePaymentSDK from 'react-native-phonepe-pg';
import { getSizes } from '../utils/pricing';
import { freePizzaText, minOrderFor, useRewardSettings } from '../utils/rewards';
import { offerIsLive, offerWhenText } from '../utils/offers';
import { bestDeal, fetchWeeklyDeals } from '../utils/weeklyDeals';

const { width } = Dimensions.get('window');
const ADDON_CARD_W = width * 0.38;

export default function CartScreen({ navigation }) {
    const {
        cartItems, subtotal, gst: couponGst, discount: couponDiscount, total: couponTotal, activeCoupon,
        updateQuantity, removeFromCart, applyCoupon, removeCoupon, clearCart
    } = useCart();
    const { user } = useAuth();
    const { selectedStore } = useStore();

    // Cart is opened both as the "CartTab" bottom-tab (tab bar visible, already
    // reserves its own bottom safe-area space) and as a standalone pushed screen
    // (from "Add to Cart" / reorder — no tab bar, needs its own safe-area padding).
    // Only add the extra bottom inset in the latter case, or it double-counts on the former.
    const bottomEdges = navigation.getParent() ? [] : ['bottom'];

    const [couponInput, setCouponInput] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('phonepe'); // 'cash' | 'phonepe'
    const [codEnabled, setCodEnabled] = useState(true);
    const [codExtraCharge, setCodExtraCharge] = useState(0);
    // Delivery or pickup, each switched on/off per store in admin Settings. Until the
    // settings load (or if they were never saved) it behaves as before: delivery only.
    const [orderType, setOrderType] = useState('delivery'); // 'delivery' | 'pickup'
    const [deliveryEnabled, setDeliveryEnabled] = useState(true);
    const [pickupEnabled, setPickupEnabled] = useState(false);
    const [pickupPhone, setPickupPhone] = useState('');
    const codFee = paymentMethod === 'cash' ? codExtraCharge : 0;
    const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
    const [isCheckingOut, setIsCheckingOut] = useState(false);
    const checkoutLock = useRef(false);
    const [activeAddress, setActiveAddress] = useState(null);
    const [minSettings, setMinSettings] = useState({});
    const minOrderAmount = minOrderFor(minSettings, orderType);
    const [availableAddons, setAvailableAddons] = useState([]);
    const [selectedAddons, setSelectedAddons] = useState([]);
    const [rewardSlices, setRewardSlices] = useState(0);
    // Pizza Rewards: with every slice collected the customer adds one free pizza.
    const reward = useRewardSettings();
    const rewardEnabled = reward.enabled;
    const slicesRequired = reward.required;
    const minOrderForSlice = reward.minOrderForSlice;
    const [freePizza, setFreePizza] = useState(null); // { product, sizeLabel }
    const [pickerOpen, setPickerOpen] = useState(false);
    const [freeOptions, setFreeOptions] = useState(null);
    const canRedeem = !!user && rewardEnabled && reward.categoryIds.length > 0 && rewardSlices >= slicesRequired;
    const addonTotal = selectedAddons.reduce((s, a) => s + Number(a.price) * a.qty, 0);
    const effectiveSubtotal = subtotal + addonTotal;

    // Weekly Offers (automatic, no code). One offer per order: today's deal or the coupon,
    // whichever saves more. Same rules as the website and the database.
    const [deals, setDeals] = useState([]);
    const [dealProducts, setDealProducts] = useState([]);
    const [dealItemAdded, setDealItemAdded] = useState(false);
    useEffect(() => {
        if (!selectedStore?.id) return;
        fetchWeeklyDeals(selectedStore.id).then(async (list) => {
            setDeals(list);
            const ids = list.map(d => d.item_product_id).filter(Boolean);
            if (ids.length) {
                const { data } = await supabase.from('products').select('*').in('id', ids);
                setDealProducts(data || []);
            }
        });
    }, [selectedStore?.id]);
    const deal = bestDeal(deals, { cartItems, sides: selectedAddons, subtotal: effectiveSubtotal, addons: availableAddons, products: dealProducts });
    const dealCounts = !!deal?.ready && deal.saving > 0 && (!deal.item || dealItemAdded);
    const dealUsed = dealCounts && (!activeCoupon || deal.saving >= couponDiscount);
    const dealDiscount = dealUsed && !deal.item ? Math.min(deal.discount, subtotal) : 0;
    const dealItem = dealUsed && deal.item ? { item: deal.item, price: deal.itemPrice } : null;
    useEffect(() => {
        if (!(deal?.item && deal.ready)) setDealItemAdded(false);
    }, [deal?.item?.id, deal?.ready]);
    // The numbers the order uses: the deal's when it wins, otherwise the coupon's.
    const discount = dealUsed ? dealDiscount : couponDiscount;
    const gst = dealUsed ? Math.round((subtotal - dealDiscount) * 0.05) : couponGst;
    const total = subtotal - discount + gst;
    const dealItemPrice = dealItem ? dealItem.price : 0;
    const finalTotal = Math.max(0, total + codFee + addonTotal + dealItemPrice);

    useEffect(() => {
        if (!canRedeem) setFreePizza(null);
    }, [canRedeem]);

    // Pizzas the customer may pick for free: available ones in the allowed categories,
    // in the allowed sizes this pizza actually comes in.
    useEffect(() => {
        if (!pickerOpen || !selectedStore?.id || reward.categoryIds.length === 0) return;
        supabase.from('products').select('*').eq('store_id', selectedStore.id).eq('is_available', true)
            .in('category_id', reward.categoryIds).order('name')
            .then(({ data }) => setFreeOptions((data || [])
                .map(product => ({
                    product,
                    sizes: getSizes(product).map(sz => sz.key).filter(k => reward.sizes.includes(k)),
                }))
                .filter(o => o.sizes.length > 0)));
    }, [pickerOpen, selectedStore?.id, reward]);

    useEffect(() => {
        if (!selectedStore?.id) return;
        supabase
            .from('store_settings')
            .select('key, value')
            .eq('store_id', selectedStore.id)
            .in('key', ['min_order_amount', 'min_order_delivery', 'min_order_pickup'])
            .then(({ data }) => {
                const m = {};
                data?.forEach(r => { m[r.key] = r.value; });
                setMinSettings(m);
            });
    }, [selectedStore?.id]);

    useEffect(() => {
        if (!selectedStore?.id) return;
        supabase.from('addons').select('*').eq('store_id', selectedStore.id).eq('is_available', true)
            .order('is_veg', { ascending: false }).order('price', { ascending: true }).order('name', { ascending: true })
            .then(({ data }) => { if (data) setAvailableAddons(data); });
    }, [selectedStore?.id]);

    useEffect(() => {
        if (!user?.id) return;
        supabase.from('profiles').select('reward_slices').eq('id', user.id).single()
            .then(({ data }) => setRewardSlices(data?.reward_slices ?? 0));
    }, [user?.id]);

    useEffect(() => {
        if (!selectedStore?.id) return;
        // COD and delivery/pickup are per store. (Reward settings come from useRewardSettings.)
        supabase.from('store_settings').select('key, value')
            .eq('store_id', selectedStore.id)
            .in('key', ['cod_enabled', 'cod_extra_charge', 'delivery_enabled', 'pickup_enabled'])
            .then((storeRes) => {
            const m = {};
            storeRes.data?.forEach(r => { m[r.key] = r.value; });
            if (m.cod_enabled !== undefined) {
                const enabled = m.cod_enabled !== 'false';
                setCodEnabled(enabled);
                if (!enabled) setPaymentMethod('phonepe');
            }
            if (m.cod_extra_charge !== undefined) setCodExtraCharge(Number(m.cod_extra_charge));
            const delivery = m.delivery_enabled !== 'false';
            const pickup = m.pickup_enabled === 'true';
            setDeliveryEnabled(delivery);
            setPickupEnabled(pickup);
            // Preselect whichever option is actually available.
            setOrderType(prev => (prev === 'pickup' && pickup) || (!delivery && pickup) ? 'pickup' : 'delivery');
        });
    }, [selectedStore?.id]);

    useFocusEffect(
        useCallback(() => {
            const fetchAddress = async () => {
                try {
                    const data = await AsyncStorage.getItem('@pizza_addresses');
                    if (data) {
                        const parsed = JSON.parse(data);
                        if (parsed && parsed.length > 0) {
                            setActiveAddress(parsed[0]);
                        } else {
                            setActiveAddress(null);
                        }
                    } else {
                        setActiveAddress(null);
                    }
                } catch {
                    // address load failed — user will see "no address" UI
                }
            };
            fetchAddress();
        }, [])
    );

    useEffect(() => {
        AsyncStorage.getItem('@pizza_pickup_phone')
            .then(saved => { if (saved) setPickupPhone(saved); })
            .catch(() => {});
    }, []);
    useEffect(() => {
        if (!pickupPhone && activeAddress?.phone) setPickupPhone(activeAddress.phone);
    }, [activeAddress?.phone]);

    // Shared validation + address fetch used by both payment paths
    const prepareCheckout = async () => {
        if (user?.id) {
            const { data: profileCheck } = await supabase
                .from('profiles')
                .select('is_blocked')
                .eq('id', user.id)
                .single();
            if (profileCheck?.is_blocked) {
                Alert.alert('Account Suspended', 'Your account has been suspended due to suspicious activity. Please contact support.');
                return null;
            }
        }
        if (!user || !user.id) {
            Alert.alert('Sign In Required', 'You must be logged in to place an order.');
            return null;
        }
        if (!selectedStore?.id) {
            Alert.alert('No Store Selected', 'Please select a store before placing an order.');
            return null;
        }
        const { data: storeSettings } = await supabase
            .from('store_settings')
            .select('key, value')
            .eq('store_id', selectedStore.id)
            .in('key', ['store_open', 'opening_time', 'closing_time']);
        const settingsMap = {};
        storeSettings?.forEach(r => { settingsMap[r.key] = r.value; });
        if (!isStoreOpen(settingsMap.store_open, settingsMap.opening_time, settingsMap.closing_time)) {
            Alert.alert('Store Closed', "We're currently closed. Please check back during our operating hours.");
            return null;
        }
        if (cartItems.length === 0) {
            Alert.alert('Empty Cart', 'Add items to your cart before checking out.');
            return null;
        }
        if (total <= 0) {
            Alert.alert('Invalid Total', 'Order total must be greater than zero.');
            return null;
        }
        const addrData = await AsyncStorage.getItem('@pizza_addresses');
        const addresses = addrData ? JSON.parse(addrData) : [];
        const deliveryAddress = addresses.length > 0 ? addresses[0] : null;
        const isPickupOrder = orderType === 'pickup';
        if (isPickupOrder) {
            const digits = pickupPhone.replace(/\D/g, '');
            if (digits.length < 10) {
                Alert.alert('Phone Number Required', 'Please enter your phone number so the store can reach you about your pickup.');
                return null;
            }
        } else if (!deliveryAddress || !deliveryAddress.address) {
            Alert.alert(
                'Delivery Address Required',
                'Please add a delivery address before placing your order.',
                [
                    { text: 'Add Address', onPress: () => navigation.navigate('SavedAddresses') },
                    { text: 'Cancel', style: 'cancel' },
                ]
            );
            return null;
        }
        // Always fetch fresh at checkout so RLS failures on mount don't silently disable the check
        const { data: minRows } = await supabase
            .from('store_settings')
            .select('key, value')
            .eq('store_id', selectedStore.id)
            .in('key', ['min_order_amount', 'min_order_delivery', 'min_order_pickup']);
        const freshMin = {};
        minRows?.forEach(r => { freshMin[r.key] = r.value; });
        const effectiveMin = minRows?.length ? minOrderFor(freshMin, orderType) : minOrderAmount;
        if (effectiveMin > 0 && effectiveSubtotal < effectiveMin) {
            const needed = effectiveMin - effectiveSubtotal;
            Alert.alert(
                'Minimum Order Required',
                `Minimum order for ${orderType === 'pickup' ? 'pickup' : 'delivery'} is ₹${effectiveMin}. Add ₹${needed} more to place your order.`
            );
            return null;
        }
        // Use receiver details if user is ordering for someone outside the zone
        const receiverData = isPickupOrder ? null : await AsyncStorage.getItem('@pizza_delivery_receiver');
        const receiver = receiverData ? JSON.parse(receiverData) : null;
        const safeName    = (receiver?.name || deliveryAddress?.name || user?.user_metadata?.name || '').trim().slice(0, 100) || 'Customer';
        const safePhone   = (isPickupOrder ? pickupPhone : (receiver?.phone || deliveryAddress.phone || '')).replace(/[^\d+\-() ]/g, '').slice(0, 20);
        // orders.delivery_address is required; a pickup order records where it is collected.
        const safeAddress = isPickupOrder
            ? `PICKUP - ${selectedStore.name}${selectedStore.address_text ? `, ${selectedStore.address_text}` : ''}`.slice(0, 300)
            : (deliveryAddress.address || '').trim().slice(0, 300);
        if (isPickupOrder) AsyncStorage.setItem('@pizza_pickup_phone', pickupPhone.trim()).catch(() => {});
        const sanitizedItems = [
            ...(dealItem ? [{
                product_id:    dealItem.item.kind === 'product' ? dealItem.item.id : null,
                product_name:  dealItem.item.name,
                size:          dealItem.item.kind === 'product' ? '' : 'Add-on',
                crust_name:    null,
                toppings_text: null,
                cheese_name:   null,
                base_name:     null,
                dips_text:     null,
                addons_text:   null,
                cheese_slice_text: null,
                instructions:  null,
                quantity:      1,
                price:         dealItem.price,
                is_reward:     false,
                is_deal:       true,
            }] : []),
            // The free pizza goes in as a plain ₹0 line; the database checks it is allowed.
            ...(freePizza ? [{
                product_id:    freePizza.product.id,
                product_name:  freePizza.product.name.trim().slice(0, 150),
                size:          freePizza.sizeLabel,
                crust_name:    null,
                toppings_text: null,
                cheese_name:   null,
                base_name:     null,
                dips_text:     null,
                addons_text:   null,
                cheese_slice_text: null,
                instructions:  null,
                quantity:      1,
                price:         0,
                is_reward:     true,
            }] : []),
            ...cartItems.filter(item => !item.isFeastCombo).map(item => ({
                product_id:    item.product.id,
                product_name:  item.product.name.trim().slice(0, 150),
                size:          item.size.label,
                crust_name:    item.crust?.name || null,
                toppings_text: item.toppings?.length > 0 ? item.toppings.map(t => t.name).join(', ') : null,
                cheese_name:   item.cheese?.name || null,
                base_name:     item.base?.name || null,
                dips_text:     item.dips?.length > 0 ? item.dips.map(d => d.name).join(', ') : null,
                addons_text:   item.addons?.length > 0 ? item.addons.map(a => a.name).join(', ') : null,
                cheese_slice_text: item.cheeseSliceChoice === 'single' ? 'Single Cheese Slice'
                    : item.cheeseSliceChoice === 'double' ? 'Double Cheese Slice' : null,
                instructions:  item.instructions?.trim() || null,
                quantity:      Math.max(1, Math.min(item.qty, 50)),
                price:         Math.round(item.unitPrice * 100) / 100,
                is_reward:     false,
            })),
            ...cartItems.filter(item => item.isFeastCombo).map(item => ({
                product_id:    null,
                product_name:  item.name,
                size:          'Feast',
                crust_name:    null,
                toppings_text: null,
                cheese_name:   null,
                base_name:     null,
                dips_text:     null,
                addons_text:   null,
                cheese_slice_text: null,
                instructions:  null,
                quantity:      Math.max(1, Math.min(item.qty, 50)),
                price:         Math.round(item.unitPrice * 100) / 100,
                is_reward:     false,
            })),
            ...selectedAddons.map(addon => ({
                product_id:    null,
                product_name:  addon.name,
                size:          'Add-on',
                crust_name:    null,
                toppings_text: null,
                cheese_name:   null,
                base_name:     null,
                dips_text:     null,
                addons_text:   null,
                cheese_slice_text: null,
                instructions:  null,
                quantity:      Math.max(1, Math.min(addon.qty, 50)),
                price:         Math.round(Number(addon.price) * 100) / 100,
                is_reward:     false,
            })),
        ];
        return { safeName, safePhone, safeAddress, sanitizedItems, deliveryAddress };
    };

    const addAddon = (addon) => {
        setSelectedAddons(prev => {
            const exists = prev.find(a => a.id === addon.id);
            return exists ? prev : [...prev, { ...addon, qty: 1 }];
        });
    };

    const updateAddonQty = (addonId, delta) => {
        setSelectedAddons(prev =>
            prev.map(a => a.id === addonId ? { ...a, qty: Math.max(1, a.qty + delta) } : a)
        );
    };

    const removeAddon = (addonId) => {
        setSelectedAddons(prev => prev.filter(a => a.id !== addonId));
    };

    const handleCheckout = async () => {
        if (!user?.id) {
            navigation.navigate('Login');
            return;
        }
        if ((orderType === 'pickup' && !pickupEnabled) || (orderType === 'delivery' && !deliveryEnabled)) {
            Alert.alert(
                orderType === 'pickup' ? 'Pickup Unavailable' : 'Delivery Unavailable',
                orderType === 'pickup' ? 'Pickup is currently unavailable. Please choose Delivery.' : 'Delivery is currently unavailable. Please choose Pickup.'
            );
            return;
        }
        if (paymentMethod === 'cash' && !codEnabled) {
            Alert.alert('Cash on Delivery Unavailable', 'Cash on Delivery is currently disabled. Please pay online to place your order.');
            setPaymentMethod('phonepe');
            return;
        }

        // One checkout at a time. The button used to lock only after prepareCheckout's
        // network checks (1-3 s on a slow connection); every extra tap in that window
        // created another order and another PhonePe payment, which then failed and
        // showed up as cancelled orders. The ref blocks a second tap instantly, before
        // React has re-rendered the disabled button.
        if (checkoutLock.current) return;
        checkoutLock.current = true;
        setIsCheckingOut(true);
        try {
            const prepared = await prepareCheckout();
            if (!prepared) return;

            if (paymentMethod === 'phonepe') {
                await handlePhonePeCheckout(prepared);
            } else {
                await handleCashCheckout(prepared);
            }
        } finally {
            checkoutLock.current = false;
            setIsCheckingOut(false);
        }
    };

    const handleCashCheckout = async ({ safeName, safePhone, safeAddress, sanitizedItems, deliveryAddress }) => {
        setIsCheckingOut(true);
        try {
            const orderData = {
                customer_id:      user.id,
                store_id:         selectedStore.id,
                customer_name:    safeName,
                customer_phone:   safePhone,
                delivery_address: safeAddress,
                subtotal:         Math.round((effectiveSubtotal + dealItemPrice) * 100) / 100,
                gst:              Math.round(gst         * 100) / 100,
                delivery_charge:  codFee,
                discount:         Math.round(discount * 100) / 100,
                total:            Math.round(finalTotal  * 100) / 100,
                payment_method:   'cash',
                payment_status:   'pending',
                promo_code:       dealUsed ? null : (activeCoupon || null),
                ...(dealUsed ? { weekly_deal_id: deal.deal.id, deal_discount: Math.round(discount * 100) / 100 } : {}),
                special_instructions: '',
                status:           'placed',
                ...(orderType === 'pickup' ? { order_type: 'pickup' } : {}),
                // The database takes the slices off once this order is paid (or placed with cash).
                ...(freePizza ? { reward_redeemed: true } : {}),
                created_at:       new Date().toISOString(),
            };

            const { data: insertedOrder, error: orderError } = await supabase
                .from('orders').insert([orderData]).select().single();
            if (orderError) {
                console.error('Order insert failed:', orderError);
                Alert.alert('Order Failed', orderError.message || 'Could not place your order. Please try again.');
                return;
            }

            const { error: itemsError } = await supabase.from('order_items').insert(
                sanitizedItems.map(item => ({ ...item, order_id: insertedOrder.id }))
            );
            if (itemsError) {
                console.error('Order items insert failed:', itemsError);
                Alert.alert('Order Failed', itemsError.message || 'Could not save order details. Please try again.');
                return;
            }


            await AsyncStorage.removeItem('@pizza_delivery_receiver');
            clearCart();
            navigation.replace('OrderSuccess', {
                orderId:      formatOrderNumber(selectedStore.slug, insertedOrder.display_id),
                total:        total,
                address:      safeAddress,
                addressTitle: orderType === 'pickup' ? 'Pickup from store' : (deliveryAddress.title || 'Home'),
                sliceEarned:  rewardEnabled && finalTotal >= minOrderForSlice,
            });
        } catch {
            Alert.alert('Error', 'Something went wrong. Please try again.');
        } finally {
            setIsCheckingOut(false);
        }
    };

    const handlePhonePeCheckout = async ({ safeName, safePhone, safeAddress, sanitizedItems, deliveryAddress }) => {
        setIsCheckingOut(true);
        let insertedOrder = null;
        try {
            // 1. Create draft order with payment_status: 'pending'
            const orderData = {
                customer_id:      user.id,
                store_id:         selectedStore.id,
                customer_name:    safeName,
                customer_phone:   safePhone,
                delivery_address: safeAddress,
                subtotal:         Math.round((effectiveSubtotal + dealItemPrice) * 100) / 100,
                gst:              Math.round(gst        * 100) / 100,
                delivery_charge:  0,
                discount:         Math.round(discount * 100) / 100,
                total:            Math.round(finalTotal * 100) / 100,
                payment_method:   'phonepe',
                payment_status:   'pending',
                promo_code:       dealUsed ? null : (activeCoupon || null),
                ...(dealUsed ? { weekly_deal_id: deal.deal.id, deal_discount: Math.round(discount * 100) / 100 } : {}),
                special_instructions: '',
                status:           'placed',
                ...(orderType === 'pickup' ? { order_type: 'pickup' } : {}),
                // The database takes the slices off once this order is paid (or placed with cash).
                ...(freePizza ? { reward_redeemed: true } : {}),
                created_at:       new Date().toISOString(),
            };

            const { data: order, error: orderError } = await supabase
                .from('orders').insert([orderData]).select().single();
            if (orderError) {
                console.error('PhonePe order insert failed:', orderError);
                Alert.alert('Order Failed', orderError.message || 'Could not initiate order. Please try again.');
                return;
            }
            insertedOrder = order;

            const { error: itemsError } = await supabase.from('order_items').insert(
                sanitizedItems.map(item => ({ ...item, order_id: insertedOrder.id }))
            );
            if (itemsError) {
                console.error('PhonePe order items insert failed:', itemsError);
                Alert.alert('Order Failed', itemsError.message || 'Could not save order details. Please try again.');
                return;
            }

            // 2. Get PhonePe payload + checksum from Edge Function
            const amountInPaise = Math.round(finalTotal * 100);
            const { data: pgData, error: fnError } = await supabase.functions.invoke('create-phonepe-order', {
                body: {
                    orderId:    `PV${insertedOrder.pay_ref ?? insertedOrder.display_id}`,
                    amount:     amountInPaise,
                    customerId: user.id,
                    phone:      safePhone,
                },
            });

            if (fnError || !pgData?.success) {
                throw new Error(pgData?.error || fnError?.message || 'Payment initiation failed');
            }

            const { token, phonePeOrderId } = pgData;

            if (!token) {
                throw new Error('No order token received from payment gateway');
            }
            if (!phonePeOrderId) {
                throw new Error('No PhonePe order ID received from payment gateway');
            }

                    // 3. Initialize PhonePe SDK and start native transaction flow
                    const sdkInit = await PhonePePaymentSDK.init(
                        process.env.EXPO_PUBLIC_PHONEPE_ENV === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX',
                        process.env.EXPO_PUBLIC_PHONEPE_MERCHANT_ID || '',
                        user.id || '',
                        false
                    );

                    if (!sdkInit) {
                        throw new Error('PhonePe SDK initialization failed');
                    }

                    const sdkRequestPayload = JSON.stringify({
                        orderId: phonePeOrderId,
                        merchantId: process.env.EXPO_PUBLIC_PHONEPE_MERCHANT_ID || '',
                        token: token,
                        paymentMode: { type: 'PAY_PAGE' },
                    });

                    const transactionResult = await PhonePePaymentSDK.startTransaction(
                        sdkRequestPayload,
                        null
                    );

                    const sdkStatus = transactionResult?.status;
                    const rawError = transactionResult?.error || '';
                    if (sdkStatus !== 'SUCCESS' && rawError.includes('USER_CANCEL')) {
                        throw new Error('USER_CANCELLED');
                    }

                    // 4. Whatever the SDK said (SUCCESS, FAILURE, INTERRUPTED…), the money may
                    // already have moved — UPI often stays PENDING for 30s+. Ask PhonePe's status
                    // API, and NEVER cancel an order unless PhonePe itself says FAILED. Cancelling
                    // a still-pending order hid paid orders from the kitchen (staff panel only
                    // shows status 'placed') and inflated the failure rate.
                    const merchantOrderId = `PV${insertedOrder.pay_ref ?? insertedOrder.display_id}`;
                    let finalState = 'PENDING';
                    const maxAttempts = sdkStatus === 'SUCCESS' ? 15 : 4; // ~45s / ~12s
                    for (let attempt = 0; attempt < maxAttempts; attempt++) {
                        try {
                            const { data: statusData, error: statusError } = await supabase.functions.invoke('check-phonepe-order-status', {
                                body: { merchantOrderId },
                            });
                            if (!statusError && statusData?.success && statusData.state) {
                                finalState = statusData.state;
                                if (finalState === 'COMPLETED' || finalState === 'FAILED') break;
                            }
                        } catch (e) {
                            // network blip — keep polling, don't treat as failure
                            console.warn('Status check failed, retrying:', e?.message);
                        }
                        await new Promise(resolve => setTimeout(resolve, 3000));
                    }

                    if (finalState !== 'COMPLETED' && finalState !== 'FAILED') {
                        // Still unknown: leave the order as pending. The PhonePe webhook will
                        // mark it paid (and it will reach the kitchen) or failed on its own.
                        insertedOrder = null; // stop the catch block from cancelling it
                        await AsyncStorage.removeItem('@pizza_delivery_receiver');
                        clearCart();
                        Alert.alert(
                            'Payment Processing',
                            'Your bank is still confirming the payment. If it goes through, your order will appear in My Orders automatically within a few minutes. Please do not pay again.',
                            [{ text: 'OK', onPress: () => navigation.navigate('OrderHistory') }]
                        );
                        return;
                    }

            if (finalState === 'COMPLETED') {
                await AsyncStorage.removeItem('@pizza_delivery_receiver');
                clearCart();
                // The real order number is given when the payment is confirmed, so read it now.
                let confirmedNo = insertedOrder.display_id;
                try {
                    const { data: fresh } = await supabase.from('orders').select('display_id').eq('id', insertedOrder.id).maybeSingle();
                    if (fresh?.display_id) confirmedNo = fresh.display_id;
                } catch (e) { /* keep the reference number */ }
                navigation.replace('OrderSuccess', {
                    orderId:      formatOrderNumber(selectedStore.slug, confirmedNo),
                    total:        total,
                    address:      safeAddress,
                    addressTitle: orderType === 'pickup' ? 'Pickup from store' : (deliveryAddress.title || 'Home'),
                    sliceEarned:  rewardEnabled && finalTotal >= minOrderForSlice,
                });
            } else {
                // PhonePe confirmed FAILED. Only cancel if the webhook hasn't marked it paid.
                const { error: cancelError } = await supabase.from('orders')
                    .update({ status: 'cancelled', payment_status: 'failed' })
                    .eq('id', insertedOrder.id)
                    .eq('customer_id', user.id)
                    .neq('payment_status', 'paid');
                if (cancelError) console.warn('Failed to mark order cancelled:', cancelError.message);
                Alert.alert('Payment Incomplete', 'Payment was not completed. Please try again.', [{ text: 'OK' }]);
            }
        } catch (error) {
            // Mark draft order as cancelled on unexpected error
            if (insertedOrder?.id) {
                const { error: cancelError } = await supabase.from('orders')
                    .update({ status: 'cancelled', payment_status: 'failed' })
                    .eq('id', insertedOrder.id)
                    .eq('customer_id', user.id)
                    .neq('payment_status', 'paid');
                if (cancelError) console.warn('Failed to mark order cancelled:', cancelError.message);
            }
            if (error?.message === 'USER_CANCELLED') {
                Alert.alert('Payment Cancelled', 'You cancelled the payment. Please try again.');
            } else {
                Alert.alert('Payment Error', error?.message || 'Something went wrong. Please try again.');
            }
        } finally {
            setIsCheckingOut(false);
        }
    };

    const handleApplyCoupon = async () => {
        const code = couponInput.trim().toUpperCase();
        if (!code) return;

        setIsApplyingCoupon(true);
        try {
            const { data, error } = await supabase
                .from('offers')
                .select('*')
                .eq('code', code)
                .eq('is_active', true)
                .single();

            if (error || !data) {
                Alert.alert('Invalid Coupon', 'This coupon code is not valid or is inactive.');
                return;
            }

            const now = new Date();
            if (data.valid_from && new Date(data.valid_from) > now) {
                Alert.alert('Not Yet Active', 'This coupon is not active yet.');
                return;
            }
            if (data.valid_to && new Date(data.valid_to) < now) {
                Alert.alert('Expired', 'This coupon has expired.');
                return;
            }
            if (!offerIsLive(data)) {
                Alert.alert('Not Valid Right Now', `${data.title ? `${data.title}: ` : ''}valid ${offerWhenText(data)}.`);
                return;
            }
            if (data.max_uses && (data.current_uses || 0) >= data.max_uses) {
                Alert.alert('Limit Reached', 'This coupon has reached its usage limit.');
                return;
            }
            if (data.min_order_amount && subtotal < data.min_order_amount) {
                Alert.alert('Minimum Order', `This coupon requires a minimum order of ₹${data.min_order_amount}.`);
                return;
            }

            const discountAmount = data.discount_type === 'percentage'
                ? Math.round(subtotal * data.discount_value / 100)
                : data.discount_value;

            applyCoupon(code, {
                type: data.discount_type,
                value: data.discount_value,
                minOrder: data.min_order_amount || 0,
            });
            setCouponInput('');
            Alert.alert('Coupon Applied!', `You save ₹${discountAmount} on this order.`);
        } catch {
            Alert.alert('Error', 'Could not verify coupon. Please try again.');
        } finally {
            setIsApplyingCoupon(false);
        }
    };

    if (cartItems.length === 0) {
        return (
            <SafeAreaView style={styles.safeContainer} edges={[...bottomEdges, 'left', 'right']}>
                <View style={styles.header}>
                    <SafeAreaView edges={['top']}>
                        <View style={styles.headerRow}>
                            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                                <ArrowLeft color="#fff" size={24} />
                            </TouchableOpacity>
                            <Text style={styles.headerTitle}>My Cart</Text>
                            <View style={{ width: 40 }} />
                        </View>
                    </SafeAreaView>
                </View>
                <View style={styles.emptyContainer}>
                    <Text style={{ fontSize: 64, marginBottom: 16 }}>🛒</Text>
                    <Text style={styles.emptyTitle}>Your cart is empty</Text>
                    <TouchableOpacity style={styles.browseBtn} onPress={() => navigation.navigate('MainTabs', { screen: 'MenuTab' })}>
                        <Text style={styles.browseBtnText}>Browse Menu</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.safeContainer} edges={[...bottomEdges, 'left', 'right']}>
            <StatusBar barStyle="light-content" />

            <View style={styles.header}>
                <SafeAreaView edges={['top']}>
                    <View style={styles.headerRow}>
                        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                            <ArrowLeft color="#fff" size={24} />
                        </TouchableOpacity>
                        <Text style={styles.headerTitle}>My Cart</Text>
                        <View style={{ width: 40 }} />
                    </View>
                </SafeAreaView>
            </View>

            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} bounces={false}>

                {/* Cart Items */}
                {cartItems.filter(item => !item.isFeastCombo).map((item) => (
                    <View key={item.cartItemId} style={styles.cartCard}>
                        <View style={styles.cartImgWrapper}>
                            {item.product.image_url ? (
                                <ThumbImage uri={item.product.image_url} style={styles.cartImg} contentFit="cover" />
                            ) : (
                                <View style={{ flex: 1, backgroundColor: '#f3feb0', justifyContent: 'center', alignItems: 'center' }}>
                                    <Text style={{ fontSize: 40 }}>🍽️</Text>
                                </View>
                            )}
                        </View>
                        <View style={styles.cartInfo}>
                            <View style={styles.cartTopRow}>
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                    <Text style={styles.cartItemName} numberOfLines={2}>{item.product.name}</Text>
                                    {!!item.size?.label && (
                                        <Text style={styles.cartItemSize}>Size: <Text style={{fontWeight:'900', color: '#0f172a'}}>{item.size.label}</Text></Text>
                                    )}
                                    {item.crust && <Text style={styles.cartItemAddon}>Crust: {item.crust.name}</Text>}
                                    {item.base && <Text style={styles.cartItemAddon}>Base: {item.base.name}</Text>}
                                    {item.toppings.length > 0 && (
                                        <Text style={styles.cartItemAddon} numberOfLines={1}>
                                            Extra: {item.toppings.map(t => t.name).join(', ')}
                                        </Text>
                                    )}
                                </View>
                                <TouchableOpacity onPress={() => removeFromCart(item.cartItemId)}>
                                    <Trash2 color="#ef4444" size={20} />
                                </TouchableOpacity>
                            </View>
                            
                            <View style={styles.cartBottomRow}>
                                <View style={styles.qtyContainer}>
                                    <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.cartItemId, -1)}>
                                        <Minus size={16} color="#94a3b8" />
                                    </TouchableOpacity>
                                    <Text style={styles.qtyText}>{item.qty}</Text>
                                    <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.cartItemId, 1)}>
                                        <Plus size={16} color="#94a3b8" />
                                    </TouchableOpacity>
                                </View>
                                <Text style={styles.cartItemPrice}>₹{item.unitPrice * item.qty}</Text>
                            </View>
                        </View>
                    </View>
                ))}

                {/* Feast Combos — added from the product detail screen */}
                {cartItems.filter(item => item.isFeastCombo).map((item) => (
                    <View key={item.cartItemId} style={styles.cartCard}>
                        <View style={styles.cartImgWrapper}>
                            <View style={{ flex: 1, backgroundColor: '#fffbeb', justifyContent: 'center', alignItems: 'center' }}>
                                <Text style={{ fontSize: 40 }}>🎉</Text>
                            </View>
                        </View>
                        <View style={styles.cartInfo}>
                            <View style={styles.cartTopRow}>
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                    <Text style={styles.cartItemName} numberOfLines={2}>{item.name}</Text>
                                    <Text style={styles.cartItemSize}>Feast Combo</Text>
                                </View>
                                <TouchableOpacity onPress={() => removeFromCart(item.cartItemId)}>
                                    <Trash2 color="#ef4444" size={20} />
                                </TouchableOpacity>
                            </View>
                            <View style={styles.cartBottomRow}>
                                <View style={styles.qtyContainer}>
                                    <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.cartItemId, -1)}>
                                        <Minus size={16} color="#94a3b8" />
                                    </TouchableOpacity>
                                    <Text style={styles.qtyText}>{item.qty}</Text>
                                    <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.cartItemId, 1)}>
                                        <Plus size={16} color="#94a3b8" />
                                    </TouchableOpacity>
                                </View>
                                <Text style={styles.cartItemPrice}>₹{item.unitPrice * item.qty}</Text>
                            </View>
                        </View>
                    </View>
                ))}

                {/* Selected Sides & Drinks — shown as cart line items too */}
                {selectedAddons.map((addon) => (
                    <View key={`addon-${addon.id}`} style={styles.cartCard}>
                        <View style={styles.cartImgWrapper}>
                            {addon.image_url ? (
                                <ThumbImage uri={addon.image_url} style={styles.cartImg} contentFit="cover" />
                            ) : (
                                <View style={{ flex: 1, backgroundColor: '#f3feb0', justifyContent: 'center', alignItems: 'center' }}>
                                    <Text style={{ fontSize: 40 }}>🥤</Text>
                                </View>
                            )}
                        </View>
                        <View style={styles.cartInfo}>
                            <View style={styles.cartTopRow}>
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                    <Text style={styles.cartItemName} numberOfLines={2}>{addon.name}</Text>
                                    <Text style={styles.cartItemSize}>Sides & Drinks</Text>
                                </View>
                                <TouchableOpacity onPress={() => removeAddon(addon.id)}>
                                    <Trash2 color="#ef4444" size={20} />
                                </TouchableOpacity>
                            </View>
                            <View style={styles.cartBottomRow}>
                                <View style={styles.qtyContainer}>
                                    <TouchableOpacity style={styles.qtyBtn} onPress={() => updateAddonQty(addon.id, -1)}>
                                        <Minus size={16} color="#94a3b8" />
                                    </TouchableOpacity>
                                    <Text style={styles.qtyText}>{addon.qty}</Text>
                                    <TouchableOpacity style={styles.qtyBtn} onPress={() => updateAddonQty(addon.id, 1)}>
                                        <Plus size={16} color="#94a3b8" />
                                    </TouchableOpacity>
                                </View>
                                <Text style={styles.cartItemPrice}>₹{addon.price * addon.qty}</Text>
                            </View>
                        </View>
                    </View>
                ))}

                {/* Sides & Drinks */}
                {availableAddons.length > 0 && (
                    <View style={styles.addonSection}>
                        <Text style={styles.addonSectionTitle}>Sides & Drinks</Text>
                        <Text style={styles.addonSectionSub}>Add something on the side</Text>
                        <FlatList
                            data={availableAddons}
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            keyExtractor={item => item.id}
                            contentContainerStyle={{ paddingRight: 8, paddingTop: 4 }}
                            snapToInterval={ADDON_CARD_W + 12}
                            decelerationRate="fast"
                            renderItem={({ item: addon }) => {
                                const selectedEntry = selectedAddons.find(a => a.id === addon.id);
                                return (
                                    <View style={styles.addonCard}>
                                        <View style={styles.addonImgWrap}>
                                            {addon.image_url
                                                ? <ThumbImage uri={addon.image_url} style={styles.addonImg} contentFit="cover" />
                                                : <View style={styles.addonImgPlaceholder}><Text style={{ fontSize: 32 }}>🥤</Text></View>
                                            }
                                        </View>
                                        <Text style={styles.addonCardName} numberOfLines={1}>{addon.name}</Text>
                                        <View style={styles.addonCardFooter}>
                                            <Text style={styles.addonCardPrice}>+₹{addon.price}</Text>
                                            {selectedEntry ? (
                                                <View style={styles.addonQtyStepper}>
                                                    <TouchableOpacity style={styles.addonQtyBtn} onPress={() => updateAddonQty(addon.id, -1)}>
                                                        <Minus size={12} color="#22973a" />
                                                    </TouchableOpacity>
                                                    <Text style={styles.addonQtyText}>{selectedEntry.qty}</Text>
                                                    <TouchableOpacity style={styles.addonQtyBtn} onPress={() => updateAddonQty(addon.id, 1)}>
                                                        <Plus size={12} color="#22973a" />
                                                    </TouchableOpacity>
                                                </View>
                                            ) : (
                                                <TouchableOpacity
                                                    style={styles.addonAddBtn}
                                                    onPress={() => addAddon(addon)}
                                                    activeOpacity={0.8}
                                                >
                                                    <Text style={styles.addonAddBtnText}>ADD</Text>
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                    </View>
                                );
                            }}
                        />
                    </View>
                )}

                {/* Weekly Offer (automatic) */}
                {deal && (
                    <View style={styles.dealSection}>
                        <View style={styles.rewardHeaderRow}>
                            <Text style={styles.dealTitle}>🎉 {deal.deal.title}</Text>
                            <Text style={styles.dealTag}>TODAY · NO CODE</Text>
                        </View>
                        {!!deal.deal.description && <Text style={styles.dealDesc}>{deal.deal.description}</Text>}
                        {!deal.ready ? (
                            !!deal.hint && <Text style={styles.dealHint}>{deal.hint}</Text>
                        ) : deal.item ? (
                            dealItemAdded ? (
                                <View style={styles.freePickedRow}>
                                    <Text style={[styles.freeName, { flex: 1 }]} numberOfLines={1}>{deal.item.name}</Text>
                                    <Text style={styles.freeTag}>{deal.itemPrice === 0 ? 'FREE' : `₹${deal.itemPrice}`}</Text>
                                    <TouchableOpacity onPress={() => setDealItemAdded(false)} style={{ padding: 6 }}>
                                        <Trash2 color="#ef4444" size={18} />
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <TouchableOpacity style={[styles.rewardToggleBtn, styles.dealBtn]} onPress={() => setDealItemAdded(true)} activeOpacity={0.85}>
                                    <Text style={[styles.rewardToggleBtnText, styles.rewardToggleBtnTextActive]}>
                                        {deal.itemPrice === 0 ? `Add your FREE ${deal.item.name}` : `Add ${deal.item.name} for ₹${deal.itemPrice}`}
                                    </Text>
                                </TouchableOpacity>
                            )
                        ) : (
                            dealUsed && <Text style={styles.dealApplied}>✓ Applied: you save ₹{discount}</Text>
                        )}
                        {!!activeCoupon && dealCounts && (
                            <Text style={styles.dealNote}>
                                {dealUsed
                                    ? `One offer per order: ${deal.deal.title} saves you more than ${activeCoupon}, so we used it.`
                                    : `One offer per order: ${activeCoupon} saves you more than ${deal.deal.title}.`}
                            </Text>
                        )}
                    </View>
                )}

                {/* Pizza Rewards: pick the free pizza */}
                {canRedeem && (
                    <View style={styles.rewardSection}>
                        <View style={styles.rewardHeaderRow}>
                            <Text style={styles.rewardTitle}>🍕 Your free pizza is ready!</Text>
                            <View style={styles.rewardBadge}>
                                <Text style={styles.rewardBadgeText}>{slicesRequired}/{slicesRequired} Slices</Text>
                            </View>
                        </View>
                        {freePizza ? (
                            <View style={styles.freePickedRow}>
                                <ThumbImage uri={freePizza.product.image_url} style={styles.freeImg} contentFit="cover" />
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.freeName} numberOfLines={1}>{freePizza.product.name}</Text>
                                    <Text style={styles.freeSize}>{freePizza.sizeLabel}</Text>
                                </View>
                                <Text style={styles.freeTag}>FREE</Text>
                                <TouchableOpacity onPress={() => setFreePizza(null)} style={{ padding: 6 }}>
                                    <Trash2 color="#ef4444" size={18} />
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <>
                                <Text style={styles.rewardDesc}>
                                    You collected all {slicesRequired} slices. Pick {freePizzaText(reward)} and add it to this order.
                                </Text>
                                <TouchableOpacity
                                    style={[styles.rewardToggleBtn, styles.rewardToggleBtnActive]}
                                    onPress={() => setPickerOpen(true)}
                                    activeOpacity={0.85}
                                >
                                    <Text style={[styles.rewardToggleBtnText, styles.rewardToggleBtnTextActive]}>Choose your FREE pizza</Text>
                                </TouchableOpacity>
                            </>
                        )}
                    </View>
                )}

                <Modal visible={pickerOpen} transparent animationType="slide" onRequestClose={() => setPickerOpen(false)}>
                    <View style={styles.pickerBackdrop}>
                        <View style={styles.pickerSheet}>
                            <View style={styles.rewardHeaderRow}>
                                <Text style={styles.rewardTitle}>Choose your free pizza</Text>
                                <TouchableOpacity onPress={() => setPickerOpen(false)} style={{ padding: 6 }}>
                                    <X color="#0f172a" size={22} />
                                </TouchableOpacity>
                            </View>
                            <Text style={styles.pickerHint}>Tap a size to add it. It is free on this order.</Text>
                            {freeOptions === null ? (
                                <ActivityIndicator style={{ marginVertical: 24 }} color="#7c3aed" />
                            ) : freeOptions.length === 0 ? (
                                <Text style={styles.pickerHint}>No free pizzas are available right now. Please try again later.</Text>
                            ) : (
                                <ScrollView style={{ maxHeight: 420 }}>
                                    {freeOptions.map(({ product, sizes }) => (
                                        <View key={product.id} style={styles.pickerRow}>
                                            <ThumbImage uri={product.image_url} style={styles.freeImg} contentFit="cover" />
                                            <View style={{ flex: 1 }}>
                                                <Text style={styles.freeName}>{product.name}</Text>
                                                <View style={styles.pickerSizes}>
                                                    {sizes.map(k => (
                                                        <TouchableOpacity
                                                            key={k}
                                                            style={styles.pickerSizeBtn}
                                                            activeOpacity={0.85}
                                                            onPress={() => {
                                                                setFreePizza({ product, sizeLabel: reward.sizeLabels[k] });
                                                                setPickerOpen(false);
                                                            }}
                                                        >
                                                            <Text style={styles.pickerSizeText}>{reward.sizeLabels[k]} · FREE</Text>
                                                        </TouchableOpacity>
                                                    ))}
                                                </View>
                                            </View>
                                        </View>
                                    ))}
                                </ScrollView>
                            )}
                        </View>
                    </View>
                </Modal>

                {/* Apply Coupon */}
                <View style={styles.couponSection}>
                    <View style={styles.couponHeader}>
                        <TagIcon color="#00b050" size={18} />
                        <Text style={styles.couponTitle}>Apply Coupon</Text>
                    </View>
                    <View style={styles.couponInputRow}>
                        <TextInput
                            style={styles.couponInput}
                            placeholder="Enter coupon code"
                            placeholderTextColor="#94a3b8"
                            value={couponInput}
                            onChangeText={setCouponInput}
                            autoCapitalize="characters"
                            editable={!activeCoupon}
                        />
                        {activeCoupon ? (
                            <TouchableOpacity style={[styles.couponApplyBtn, { backgroundColor: '#ef4444' }]} onPress={removeCoupon}>
                                <Text style={styles.couponApplyBtnText}>REMOVE</Text>
                            </TouchableOpacity>
                        ) : (
                            <TouchableOpacity style={styles.couponApplyBtn} onPress={handleApplyCoupon} disabled={isApplyingCoupon}>
                                {isApplyingCoupon
                                    ? <ActivityIndicator size="small" color="#0f172a" />
                                    : <Text style={styles.couponApplyBtnText}>APPLY</Text>
                                }
                            </TouchableOpacity>
                        )}
                    </View>
                    {activeCoupon && (
                        <Text style={[styles.couponHint, { color: '#00b050', fontWeight: '700' }]}>
                            ✓ Coupon <Text style={{fontWeight:'900'}}>{activeCoupon}</Text> applied — you save ₹{discount}
                        </Text>
                    )}
                </View>

                {/* Bill Details */}
                <View style={styles.billSection}>
                    <Text style={styles.billTitle}>Bill Details</Text>
                    
                    <View style={styles.billRow}>
                        <Text style={styles.billLabel}>Subtotal</Text>
                        <Text style={styles.billValue}>₹{effectiveSubtotal}</Text>
                    </View>
                    {dealItem && (
                        <View style={styles.billRow}>
                            <Text style={[styles.billLabel, { color: '#00b050', flex: 1 }]} numberOfLines={1}>🎉 {dealItem.item.name}</Text>
                            <Text style={[styles.billValue, { color: '#00b050' }]}>{dealItem.price === 0 ? 'FREE' : `₹${dealItem.price}`}</Text>
                        </View>
                    )}
                    {discount > 0 && (
                        <View style={styles.billRow}>
                            <Text style={[styles.billLabel, { color: '#00b050' }]}>{dealUsed ? `🎉 ${deal.deal.title}` : 'Discount'}</Text>
                            <Text style={[styles.billValue, { color: '#00b050' }]}>-₹{discount}</Text>
                        </View>
                    )}
                    <View style={styles.billRow}>
                        <Text style={styles.billLabel}>GST (5%)</Text>
                        <Text style={styles.billValue}>₹{gst}</Text>
                    </View>
                    {codFee > 0 && (
                        <View style={styles.billRow}>
                            <Text style={styles.billLabel}>COD Handling Fee</Text>
                            <Text style={styles.billValue}>₹{codFee}</Text>
                        </View>
                    )}
                    {freePizza && (
                        <View style={styles.billRow}>
                            <Text style={[styles.billLabel, { color: '#7c3aed', flex: 1 }]} numberOfLines={1}>🍕 Free pizza: {freePizza.product.name}</Text>
                            <Text style={[styles.billValue, { color: '#7c3aed' }]}>FREE</Text>
                        </View>
                    )}

                    <View style={styles.divider} />

                    <View style={[styles.billRow, { marginTop: 12 }]}>
                        <Text style={styles.totalLabel}>Total</Text>
                        <Text style={styles.totalValue}>₹{finalTotal}</Text>
                    </View>
                </View>

                {/* Minimum Order Banner */}
                {minOrderAmount > 0 && effectiveSubtotal < minOrderAmount && (
                    <View style={[styles.minOrderBanner, styles.minOrderBannerWarn]}>
                        <Text style={[styles.minOrderBannerText, { color: '#92400e' }]}>
                            ⚠ Add ₹{minOrderAmount - effectiveSubtotal} more · Min. order ₹{minOrderAmount}
                        </Text>
                    </View>
                )}

                {/* Delivery or Pickup */}
                <View style={styles.paymentSection}>
                    <Text style={styles.paymentTitle}>How do you want your order?</Text>
                    <View style={styles.paymentToggle}>
                        {[
                            { key: 'delivery', label: 'Delivery', Icon: Truck, enabled: deliveryEnabled },
                            { key: 'pickup', label: 'Pickup', Icon: Store, enabled: pickupEnabled },
                        ].map(opt => {
                            const active = orderType === opt.key && opt.enabled;
                            return (
                                <TouchableOpacity
                                    key={opt.key}
                                    style={[styles.paymentPill, active && styles.paymentPillActive, !opt.enabled && styles.typePillDisabled]}
                                    onPress={() => opt.enabled && setOrderType(opt.key)}
                                    disabled={!opt.enabled}
                                    activeOpacity={0.8}
                                >
                                    <opt.Icon size={18} color={active ? '#fff' : '#64748b'} />
                                    <View>
                                        <Text style={[styles.paymentPillText, active && styles.paymentPillTextActive]}>{opt.label}</Text>
                                        {!opt.enabled && <Text style={styles.typeUnavailable}>Currently unavailable</Text>}
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>

                {orderType === 'pickup' ? (
                    <View style={styles.addressSection}>
                        <Text style={styles.addressTitle}>Pickup From</Text>
                        <View style={[styles.addressCard, { marginTop: 10 }]}>
                            <View style={styles.addressIconBox}>
                                <Store color="#22973a" size={20} />
                            </View>
                            <View style={styles.addressInfo}>
                                <Text style={styles.addressName}>{selectedStore?.name || 'Pizza Virus'}</Text>
                                {selectedStore?.address_text ? <Text style={styles.addressText} numberOfLines={2}>{selectedStore.address_text}</Text> : null}
                            </View>
                        </View>
                        <Text style={[styles.addressName, { marginTop: 14 }]}>Your phone number</Text>
                        <TextInput
                            style={styles.pickupPhoneInput}
                            value={pickupPhone}
                            onChangeText={setPickupPhone}
                            placeholder="10-digit mobile number"
                            placeholderTextColor="#94a3b8"
                            keyboardType="phone-pad"
                            maxLength={15}
                        />
                        <Text style={styles.pickupNote}>We will tell you when your order is ready to collect.</Text>
                    </View>
                ) : (
                <View style={styles.addressSection}>
                    <View style={styles.addressHeaderRow}>
                        <Text style={styles.addressTitle}>Delivery Address</Text>
                        <TouchableOpacity onPress={() => navigation.navigate('SavedAddresses')}>
                            <Text style={styles.changeAddressText}>{activeAddress ? 'CHANGE' : 'ADD ADDRESS'}</Text>
                        </TouchableOpacity>
                    </View>

                    {activeAddress ? (
                        <View>
                            <View style={styles.addressCard}>
                                <View style={styles.addressIconBox}>
                                    <MapPin color="#22973a" size={20} />
                                </View>
                                <View style={styles.addressInfo}>
                                    <Text style={styles.addressName}>{activeAddress.title}</Text>
                                    <Text style={styles.addressText} numberOfLines={2}>{activeAddress.address}</Text>
                                </View>
                            </View>

                        </View>
                    ) : (
                        <TouchableOpacity style={styles.noAddressCard} onPress={() => navigation.navigate('SavedAddresses')}>
                            <MapPin color="#94a3b8" size={24} />
                            <Text style={styles.noAddressText}>No address selected. Tap to add.</Text>
                        </TouchableOpacity>
                    )}
                </View>
                )}

                {/* Payment Method */}
                <View style={styles.paymentSection}>
                    <Text style={styles.paymentTitle}>Payment Method</Text>
                    <View style={styles.paymentToggle}>
                        <TouchableOpacity
                            style={[styles.paymentPill, paymentMethod === 'phonepe' && styles.paymentPillActive]}
                            onPress={() => setPaymentMethod('phonepe')}
                            activeOpacity={0.8}
                        >
                            <Smartphone size={18} color={paymentMethod === 'phonepe' ? '#fff' : '#64748b'} />
                            <Text style={[styles.paymentPillText, paymentMethod === 'phonepe' && styles.paymentPillTextActive]}>
                                Pay Online
                            </Text>
                        </TouchableOpacity>
                        {codEnabled && (
                            <TouchableOpacity
                                style={[styles.paymentPill, paymentMethod === 'cash' && styles.paymentPillActive]}
                                onPress={() => setPaymentMethod('cash')}
                                activeOpacity={0.8}
                            >
                                <Banknote size={18} color={paymentMethod === 'cash' ? '#fff' : '#64748b'} />
                                <Text style={[styles.paymentPillText, paymentMethod === 'cash' && styles.paymentPillTextActive]}>
                                    {orderType === 'pickup' ? 'Cash at Pickup' : 'Cash on Delivery'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    {paymentMethod === 'cash' && codExtraCharge > 0 && (
                        <Text style={styles.codFeeNote}>+ ₹{codExtraCharge} handling fee applies for cash payment</Text>
                    )}
                </View>

                <View style={{ height: 40 }} />
            </ScrollView>

            <View style={styles.checkoutFooter}>
                <TouchableOpacity
                    style={styles.checkoutBtn}
                    onPress={handleCheckout}
                    disabled={isCheckingOut}
                >
                    {isCheckingOut
                        ? <ActivityIndicator color="#fff" />
                        : <Text style={styles.checkoutBtnText}>
                            {user ? 'PROCEED TO CHECKOUT' : 'SIGN IN TO CHECKOUT'}  ₹{finalTotal}
                          </Text>
                    }
                </TouchableOpacity>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safeContainer: { flex: 1, backgroundColor: '#f1f5f9' },
    header: {
        backgroundColor: '#22973a',
    },
    headerRow: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, height: 60,
    },
    backBtn: {
        width: 40, height: 40, justifyContent: 'center', alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 20,
    },
    headerTitle: { fontSize: 22, fontWeight: '900', color: '#ffffff' },
    scrollContent: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 40 },
    // Cart Cards
    cartCard: {
        flexDirection: 'row', backgroundColor: '#ffffff', borderRadius: 20, padding: 12, marginBottom: 16,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    },
    cartImgWrapper: {
        width: 100, height: 100, borderRadius: 16, backgroundColor: '#f3feb0', overflow: 'hidden',
    },
    cartImg: { width: '100%', height: '100%', resizeMode: 'cover' },
    cartInfo: { flex: 1, marginLeft: 14, justifyContent: 'space-between' },
    cartTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    cartItemName: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
    cartItemSize: { fontSize: 12, color: '#64748b', marginTop: 4 },
    cartItemAddon: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
    cartBottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
    qtyContainer: {
        flexDirection: 'row', alignItems: 'center', backgroundColor: '#f0fdf4', borderRadius: 24, padding: 3,
    },
    qtyBtn: {
        width: 28, height: 28, backgroundColor: '#ffffff', borderRadius: 14,
        justifyContent: 'center', alignItems: 'center',
        shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 3, elevation: 1,
    },
    qtyText: { fontSize: 14, fontWeight: '900', color: '#0f172a', paddingHorizontal: 12 },
    cartItemPrice: { fontSize: 18, fontWeight: '900', color: '#00b050' },
    // Coupon Section
    couponSection: {
        backgroundColor: '#ffffff', borderRadius: 20, padding: 20, marginBottom: 16,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    },
    couponHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    couponTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginLeft: 8 },
    couponInputRow: { flexDirection: 'row', alignItems: 'center' },
    couponInput: {
        flex: 1, height: 50, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12,
        paddingHorizontal: 16, fontSize: 14, color: '#0f172a', marginRight: 12,
    },
    couponApplyBtn: { backgroundColor: '#ffc000', height: 50, paddingHorizontal: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    couponApplyBtnText: { color: '#0f172a', fontWeight: '900', fontSize: 14, letterSpacing: 0.5 },
    couponHint: { fontSize: 12, color: '#64748b', marginTop: 10 },
    // Bill Details
    billSection: {
        backgroundColor: '#ffffff', borderRadius: 20, padding: 20,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    },
    billTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginBottom: 16 },
    billRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
    billLabel: { fontSize: 14, color: '#64748b' },
    billValue: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
    divider: { height: 1, borderWidth: 1, borderColor: '#e2e8f0', borderStyle: 'dashed', marginVertical: 4 },
    totalLabel: { fontSize: 18, fontWeight: '900', color: '#0f172a' },
    totalValue: { fontSize: 22, fontWeight: '900', color: '#00b050' },
    // Footer
    checkoutFooter: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 6, backgroundColor: '#ffffff' },
    checkoutBtn: {
        backgroundColor: '#00b050', height: 60, borderRadius: 20, justifyContent: 'center', alignItems: 'center',
        shadowColor: '#00b050', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
    },
    checkoutBtnText: { color: '#ffffff', fontWeight: '900', fontSize: 16, letterSpacing: 1 },
    // Empty State
    emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    emptyTitle: { fontSize: 22, fontWeight: '900', color: '#0f172a', marginTop: 16, marginBottom: 20 },
    browseBtn: { backgroundColor: '#22973a', paddingHorizontal: 30, paddingVertical: 14, borderRadius: 14 },
    browseBtnText: { color: '#ffffff', fontWeight: '900', fontSize: 14 },
    // Address Section
    addressSection: {
        backgroundColor: '#ffffff', borderRadius: 20, padding: 20, marginTop: 16,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    },
    addressHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    addressTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a' },
    changeAddressText: { fontSize: 13, fontWeight: '800', color: '#00b050' },
    addressCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' },
    addressIconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#dcfce7', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
    addressInfo: { flex: 1 },
    addressName: { fontSize: 14, fontWeight: '800', color: '#0f172a', marginBottom: 2 },
    addressText: { fontSize: 13, color: '#64748b' },
    relocateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#dcfce7', borderRadius: 12, padding: 12, marginTop: 12, borderWidth: 1, borderColor: '#22973a', gap: 8 },
    relocateBtnText: { fontSize: 13, fontWeight: '800', color: '#22973a', letterSpacing: 0.5 },
    noAddressCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', borderStyle: 'dashed' },
    noAddressText: { fontSize: 14, fontWeight: '600', color: '#64748b', marginLeft: 12 },
    // Payment Method Section
    paymentSection: {
        backgroundColor: '#ffffff', borderRadius: 20, padding: 20, marginTop: 16,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    },
    paymentTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginBottom: 12 },
    paymentToggle: { flexDirection: 'row', gap: 10 },
    paymentPill: {
        flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 8, paddingVertical: 14, borderRadius: 14,
        backgroundColor: '#f8fafc', borderWidth: 1.5, borderColor: '#e2e8f0',
    },
    paymentPillActive: { backgroundColor: '#22973a', borderColor: '#22973a' },
    paymentPillText: { fontSize: 13, fontWeight: '700', color: '#64748b' },
    paymentPillTextActive: { color: '#ffffff' },
    typePillDisabled: { backgroundColor: '#f1f5f9', borderColor: '#e2e8f0', opacity: 0.55 },
    typeUnavailable: { fontSize: 10, fontWeight: '600', color: '#94a3b8' },
    pickupPhoneInput: {
        marginTop: 8, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, fontWeight: '600', color: '#0f172a',
    },
    pickupNote: { fontSize: 12, color: '#64748b', marginTop: 6 },
    codFeeNote: { fontSize: 12, color: '#f97316', fontWeight: '600', marginTop: 8, textAlign: 'center' },
    minOrderBanner: { borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, marginTop: 12, alignItems: 'center' },
    minOrderBannerWarn: { backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d' },
    minOrderBannerText: { fontSize: 13, fontWeight: '800' },
    // Sides & Drinks (Addons)
    addonSection: {
        backgroundColor: '#fff', borderRadius: 20, padding: 20, marginBottom: 16,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
    },
    addonSectionTitle: { fontSize: 16, fontWeight: '900', color: '#0f172a', marginBottom: 4 },
    addonSectionSub: { fontSize: 12, color: '#64748b', fontWeight: '600', marginBottom: 14 },
    addonCard: {
        width: ADDON_CARD_W,
        backgroundColor: '#f8fafc',
        borderRadius: 16,
        overflow: 'hidden',
        marginRight: 12,
        borderWidth: 1.5, borderColor: '#e2e8f0',
    },
    addonImgWrap: { width: '100%', height: 90, backgroundColor: '#f3feb0', position: 'relative' },
    addonImg: { width: '100%', height: '100%', resizeMode: 'cover' },
    addonImgPlaceholder: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f3feb0' },
    vegMark: {
        position: 'absolute', top: 8, left: 8,
        width: 15, height: 15, borderRadius: 3, borderWidth: 1.5, backgroundColor: '#fff',
        justifyContent: 'center', alignItems: 'center',
    },
    vegMarkDot: { width: 7, height: 7, borderRadius: 3.5 },
    addonCardName: { fontSize: 13, fontWeight: '800', color: '#0f172a', marginHorizontal: 10, marginTop: 8 },
    addonCardFooter: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        marginHorizontal: 10, marginTop: 6, marginBottom: 10,
    },
    addonCardPrice: { fontSize: 13, fontWeight: '800', color: '#64748b' },
    addonAddBtn: {
        paddingHorizontal: 12, paddingVertical: 5, borderRadius: 10,
        backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#22973a',
    },
    addonAddBtnText: { fontSize: 11, fontWeight: '900', color: '#22973a', letterSpacing: 0.5 },
    addonQtyStepper: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: '#f0fdf4', borderRadius: 10, borderWidth: 1.5, borderColor: '#22973a',
        paddingHorizontal: 6, paddingVertical: 3,
    },
    addonQtyBtn: { padding: 2 },
    addonQtyText: { fontSize: 12, fontWeight: '900', color: '#0f172a', minWidth: 14, textAlign: 'center' },
    // Free Pizza Reward
    rewardSection: {
        backgroundColor: '#faf5ff', borderRadius: 20, padding: 18, marginBottom: 16,
        borderWidth: 1.5, borderColor: '#e9d5ff',
        shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.08, shadowRadius: 8, elevation: 2,
    },
    rewardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    rewardTitle: { fontSize: 16, fontWeight: '900', color: '#581c87' },
    rewardBadge: { backgroundColor: '#ede9fe', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
    rewardBadgeText: { fontSize: 12, fontWeight: '900', color: '#7c3aed' },
    rewardDesc: { fontSize: 13, color: '#6b21a8', fontWeight: '600', lineHeight: 18, marginBottom: 14 },
    rewardToggleBtn: {
        backgroundColor: '#fff', borderWidth: 2, borderColor: '#c4b5fd', borderRadius: 14,
        paddingVertical: 14, alignItems: 'center',
    },
    rewardToggleBtnActive: { backgroundColor: '#7c3aed', borderColor: '#7c3aed' },
    rewardToggleBtnText: { fontSize: 14, fontWeight: '900', color: '#7c3aed', letterSpacing: 0.3 },
    rewardToggleBtnTextActive: { color: '#fff' },
    dealSection: {
        backgroundColor: '#fffbeb', borderRadius: 20, padding: 18, marginBottom: 16,
        borderWidth: 1.5, borderColor: '#fcd34d',
    },
    dealTitle: { fontSize: 16, fontWeight: '900', color: '#78350f', flex: 1 },
    dealTag: { fontSize: 10, fontWeight: '900', color: '#b45309' },
    dealDesc: { fontSize: 13, color: '#92400e', fontWeight: '600', marginBottom: 8 },
    dealHint: { fontSize: 13, color: '#b45309', fontWeight: '800' },
    dealApplied: { fontSize: 14, color: '#00b050', fontWeight: '900' },
    dealNote: { fontSize: 12, color: '#475569', fontWeight: '700', marginTop: 8 },
    dealBtn: { backgroundColor: '#16a34a', borderColor: '#16a34a' },
    freePickedRow: {
        flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff',
        borderRadius: 14, borderWidth: 1.5, borderColor: '#c4b5fd', padding: 10,
    },
    freeImg: { width: 52, height: 52, borderRadius: 12, backgroundColor: '#f1f5f9' },
    freeName: { fontSize: 14, fontWeight: '900', color: '#0f172a' },
    freeSize: { fontSize: 12, fontWeight: '600', color: '#64748b', marginTop: 2 },
    freeTag: { fontSize: 13, fontWeight: '900', color: '#00b050' },
    pickerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    pickerSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34 },
    pickerHint: { fontSize: 13, color: '#64748b', fontWeight: '600', marginBottom: 12 },
    pickerRow: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, marginBottom: 10,
        borderRadius: 14, borderWidth: 1.5, borderColor: '#e2e8f0',
    },
    pickerSizes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
    pickerSizeBtn: { backgroundColor: '#facc15', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
    pickerSizeText: { fontSize: 12, fontWeight: '900', color: '#0f172a' },
});
