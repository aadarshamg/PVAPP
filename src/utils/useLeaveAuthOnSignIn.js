import { useEffect } from 'react';
import { StackActions } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';

// The sign-in screens are opened on top of the app (people browse without an account
// and sign in when they check out or open their orders). Once signed in, close them and
// go back to the app; the cart is kept, so the customer carries on where they were.
export function useLeaveAuthOnSignIn(navigation) {
    const { session } = useAuth();
    useEffect(() => {
        if (session && navigation.canGoBack()) navigation.dispatch(StackActions.popToTop());
    }, [session, navigation]);
}
