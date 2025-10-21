import {
    onAuthStateChanged,
    GoogleAuthProvider,
    signInWithPopup,
    signOut,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updateProfile
} from 'firebase/auth';
import { auth } from './firebase.js';
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase.js';
import { logger } from './utils.js';

let currentUser = null;

// --- AUTHENTICATION ---
async function handleLogin() {
    try {
        logger.info('Starting Google login process...');
        const provider = new GoogleAuthProvider();
        provider.addScope('email');
        provider.addScope('profile');

        logger.info('Attempting sign in with popup...');
        const result = await signInWithPopup(auth, provider);
        const user = result.user;

        logger.info('Login successful, creating/updating user profile', { email: user.email });
        // Create or update user profile in Firestore
        await createOrUpdateUserProfile(user);

        logger.info('Login and profile creation complete', { displayName: user.displayName });
        return user;
    } catch (error) {
        logger.error('Login failed', {
            code: error.code,
            message: error.message,
            stack: error.stack
        });

        let errorMessage = 'Login failed. Please try again.';
        if (error.code === 'auth/popup-closed-by-user') {
            errorMessage = 'Login was cancelled.';
        } else if (error.code === 'auth/network-request-failed') {
            errorMessage = 'Network error. Please check your internet connection.';
        } else if (error.code === 'auth/popup-blocked') {
            errorMessage = 'Popup was blocked. Please allow popups for this site.';
        }

        alert(errorMessage);
        throw error;
    }
}

// PRD Section 3.2: Email/Password Authentication
async function handleEmailSignUp(email, password, displayName) {
    try {
        logger.info('Starting email signup process', { email });

        // Create user with email/password
        const result = await createUserWithEmailAndPassword(auth, email, password);
        const user = result.user;

        // Update the user's display name
        if (displayName) {
            await updateProfile(user, { displayName });
        }

        logger.info('Email signup successful, creating user profile', { email });

        // Create user profile in Firestore with updated display name
        const updatedUser = {
            ...user,
            displayName: displayName || user.displayName
        };

        await createOrUpdateUserProfile(updatedUser);

        logger.info('Email signup and profile creation complete', { displayName });
        return updatedUser;
    } catch (error) {
        logger.error('Email signup failed', error);

        let errorMessage = 'Signup failed. Please try again.';
        if (error.code === 'auth/email-already-in-use') {
            errorMessage = 'This email is already registered. Please try logging in instead.';
        } else if (error.code === 'auth/weak-password') {
            errorMessage = 'Password is too weak. Please use at least 6 characters.';
        } else if (error.code === 'auth/invalid-email') {
            errorMessage = 'Please enter a valid email address.';
        }

        throw new Error(errorMessage);
    }
}

async function handleEmailSignIn(email, password) {
    try {
        logger.info('Starting email login process', { email });

        const result = await signInWithEmailAndPassword(auth, email, password);
        const user = result.user;

        logger.info('Email login successful, updating user profile', { email });
        await createOrUpdateUserProfile(user);

        logger.info('Email login complete', { displayName: user.displayName });
        return user;
    } catch (error) {
        logger.error('Email login failed', error);

        let errorMessage = 'Login failed. Please check your credentials.';
        if (error.code === 'auth/user-not-found') {
            errorMessage = 'No account found with this email. Please sign up first.';
        } else if (error.code === 'auth/wrong-password') {
            errorMessage = 'Incorrect password. Please try again.';
        } else if (error.code === 'auth/invalid-email') {
            errorMessage = 'Please enter a valid email address.';
        } else if (error.code === 'auth/too-many-requests') {
            errorMessage = 'Too many failed attempts. Please try again later.';
        }

        throw new Error(errorMessage);
    }
}

async function createOrUpdateUserProfile(user) {
    try {
        logger.info('Creating/updating user profile', { email: user.email });
        const userRef = doc(db, 'users', user.uid);

        // Check if user already exists
        const existingDoc = await getDoc(userRef);

        if (existingDoc.exists()) {
            // Existing user - update profile info and backfill tokens if missing
            const existingData = existingDoc.data() || {};
            const updateData = {
                email: user.email,
                displayName: user.displayName,
                photoURL: user.photoURL,
                lastLoginAt: serverTimestamp()
            };

            // Backfill: If this user predates token system or tokenCount missing, grant Free Tier
            if (existingData.tokenCount === undefined) {
                logger.info('Backfilling Free Tier tokens for existing user', { email: user.email });
                updateData.tokenCount = 5000; // PRD: 5,000 tokens
                updateData.monthlyTokensUsed = existingData.monthlyTokensUsed || 0;
                updateData.lastMonthlyReset = existingData.lastMonthlyReset || serverTimestamp();

                const history = Array.isArray(existingData.tokenGrantHistory)
                    ? existingData.tokenGrantHistory.slice(-20)
                    : [];
                updateData.tokenGrantHistory = [
                    ...history,
                    {
                        amount: 5000,
                        reason: 'Backfill Free Tier grant',
                        timestamp: serverTimestamp()
                    }
                ];
            }

            logger.info('Updating existing user profile (with possible token backfill)', { email: user.email });
            await setDoc(userRef, updateData, { merge: true });

            const userData = existingDoc.data();
            logger.info('Existing user login - current token balance', { tokenCount: userData.tokenCount || 0 });
        } else {
            // PRD Section 3.2: New user setup with Free Tier
            const userData = {
                uid: user.uid,
                email: user.email,
                displayName: user.displayName,
                photoURL: user.photoURL,
                createdAt: serverTimestamp(),
                lastLoginAt: serverTimestamp(),

                // PRD Section 3.5: Free Tier subscription setup
                subscriptionTier: 'free', // PRD: Free Tier
                tokenCount: 5000, // PRD: 5,000 tokens granted automatically
                monthlyTokensUsed: 0,
                lastMonthlyReset: serverTimestamp(),

                // PRD Section 3.2: Initial token grant
                tokenGrantHistory: [{
                    amount: 5000,
                    reason: 'Initial Free Tier grant',
                    timestamp: serverTimestamp()
                }]
            };

            logger.info('Creating new user with Free Tier token grant', { email: user.email });
            await setDoc(userRef, userData);

            logger.info('New user created successfully with Free Tier subscription');
        }
    } catch (error) {
        logger.error('Error creating/updating user profile', error);
        throw error;
    }
}

function handleLogout() {
    signOut(auth).catch(error => {
        logger.error('Logout failed', error);
        alert('Logout failed. Please try again.');
    });
}

function initAuth(onAuthStateChangeCallback) {
    onAuthStateChanged(auth, user => {
        currentUser = user;
        onAuthStateChangeCallback(user);
    });
}

function getCurrentUser() {
    return currentUser;
}

// Get user's current token balance
async function getUserTokenBalance(userId) {
    logger.info('Fetching user token balance', { userId });
    if (!userId) {
        logger.warn('No userId provided to getUserTokenBalance');
        return 0;
    }

    try {
        logger.info('Attempting to fetch user document from Firestore', { userId });
        const userRef = doc(db, 'users', userId);
        const userSnap = await getDoc(userRef);

        if (userSnap.exists()) {
            const userData = userSnap.data();
            const balance = userData.tokenCount || 0; // PRD compliance: use tokenCount
            logger.info('Retrieved token balance', { userId, balance });
            logger.debug('Full user data for token balance', userData);
            return balance;
        } else {
            logger.info('No user document found during token balance lookup', { userId });
            return 0;
        }
    } catch (error) {
        logger.error('Error getting token balance', {
            userId,
            code: error.code,
            message: error.message,
            stack: error.stack
        });
        return 0;
    }
}

// Force refresh user tokens (emergency function)
async function forceRefreshTokens() {
    const user = getCurrentUser();
    if (!user) {
        logger.error('Cannot force refresh tokens without an authenticated user');
        return false;
    }

    try {
        logger.info('Force refreshing tokens', { email: user.email });
        await createOrUpdateUserProfile(user);
        return true;
    } catch (error) {
        logger.error('Failed to force refresh tokens', error);
        return false;
    }
}

export {
    initAuth,
    handleLogin,
    handleEmailSignUp,
    handleEmailSignIn,
    handleLogout,
    getCurrentUser,
    createOrUpdateUserProfile,
    getUserTokenBalance,
    forceRefreshTokens
};
