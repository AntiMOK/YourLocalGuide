import {
    initAuth,
    getCurrentUser,
    handleLogin,
    handleLogout
} from './auth.js';
import {
    loadGuideById,
    handleLikeClick,
    handleCommentSubmit,
    loadUserLibrary,
    loadAllGuides,
    loadMyGuides,
    getUserCoins,
    initializeUserSubscription,
    deductCoins,
    updateUserSubscription
} from './firestore.js';
import {
    handleSearch,
    callCloudFunction,
    handleUseLocationClick,
    handleShareClick
} from './api.js';
import * as ui from './ui.js';
import { logger, ErrorHandler, InputValidator, RateLimit } from './utils.js';
import { TOKEN_COSTS, SUBSCRIPTION_PLANS } from './app-config.js';

// Application State
export const state = {
    currentView: 'home',
    currentUser: null,
    currentGuideData: [],
    currentSearchParams: null,
    currentGuideId: null,
    isCurrentGuideLiked: false,
    // User's purchased app credits (separate from AI API costs)
    userCredits: 0,
    isGenerating: false,
};

export function getState() {
    return state;
}

// Coin Management System
async function updateCoinDisplay() {
    const tokenContainer = ui.elements.tokenContainer;
    if (!tokenContainer) return;

    if (state.currentUser) {
        const coins = await getUserCoins(state.currentUser.uid);
        state.userCredits = coins;
        tokenContainer.innerHTML = `
            <div class="coin-balance">
                <span class="coin-icon">🪙</span>
                <span class="coin-amount">${coins.toLocaleString()}</span>
            </div>
        `;
        tokenContainer.style.display = 'flex';
    } else {
        tokenContainer.innerHTML = '';
        tokenContainer.style.display = 'none';
    }
}

// Load user's coin balance
async function loadUserCredits() {
    if (!state.currentUser) {
        state.userCredits = 0;
        updateCoinDisplay();
        return;
    }

    try {
        const coins = await getUserCoins(state.currentUser.uid);
        state.userCredits = coins;
        updateCoinDisplay();
        logger.info('User coins loaded', { coins });
    } catch (error) {
        logger.error('Error loading user coins', error);
        state.userCredits = 0;
    }
}

// Check if user can afford an action
async function checkCoinsAndProceed(cost, actionType) {
    // Check if user is logged in
    if (!state.currentUser) {
        ui.showToast('Please sign in to generate guides', 'info');
        setTimeout(() => navigateTo('home'), 1500);
        return false;
    }

    // Get current balance
    const currentCoins = await getUserCoins(state.currentUser.uid);
    state.userCredits = currentCoins;

    // Check if enough coins
    if (currentCoins < cost) {
        ui.showToast(`Not enough coins! You need ${cost} coins but have ${currentCoins}`, 'error');
        setTimeout(() => navigateTo('store'), 1500);
        return false;
    }

    // Deduct coins
    try {
        await deductCoins(state.currentUser.uid, cost, actionType);
        state.userCredits -= cost;
        updateCoinDisplay();
        logger.info('Coins deducted', { cost, actionType, remaining: state.userCredits });
        return true;
    } catch (error) {
        if (error.message === 'INSUFFICIENT_COINS') {
            ui.showToast(`Not enough coins! Redirecting to store...`, 'error');
            setTimeout(() => navigateTo('store'), 1500);
        } else {
            ui.showToast('Error processing coins. Please try again.', 'error');
        }
        return false;
    }
}

// Legacy function kept for compatibility
function canAffordAction(_creditCost) {
    return true; // Actual check done in checkCoinsAndProceed
}

// Legacy function kept for compatibility
async function deductCredits(_creditCost, _description) {
    return true; // Actual deduction done in checkCoinsAndProceed
}

// Add coins to user's account (for subscription upgrades)
async function addCredits(amount, reason = 'Subscription upgrade') {
    if (!state.currentUser) return false;

    try {
        // Update in Firestore
        const currentCoins = await getUserCoins(state.currentUser.uid);
        const newBalance = currentCoins + amount;
        
        await updateUserSubscription(state.currentUser.uid, 'upgraded', newBalance);
        
        state.userCredits = newBalance;
        updateCoinDisplay();
        ui.showToast(`Added ${amount.toLocaleString()} coins`, 'success');
        return true;
    } catch (error) {
        logger.error('Credit addition failed', error);
        return false;
    }
}

// Navigation
function navigateTo(view) {
    state.currentView = view;
    ui.updateView(view);

    if (view === 'explore') {
        loadAllGuides();
    } else if (view === 'my-guides') {
        loadMyGuides();
    } else if (view === 'library') {
        loadUserLibrary();
    } else if (view === 'store') {
        // Render subscription plans when navigating to store
        setTimeout(() => renderStoreView(), 100);
    }

    ui.toggleMobileMenu(true);
    window.scrollTo(0, 0);
}

// Render subscription plans
function renderStoreView() {
    const currentPlan = state.currentUser?.subscription || 'free';
    ui.renderSubscriptionPlans(SUBSCRIPTION_PLANS, currentPlan, handleSelectPlan);
}

// Handle plan selection
async function handleSelectPlan(plan) {
    if (!state.currentUser) {
        ui.showToast('Please sign in first', 'error');
        return;
    }

    if (plan.id === 'free') {
        // Free plan - just confirm
        try {
            await updateUserSubscription(state.currentUser.uid, 'free', 300);
            state.userCredits = 300;
            updateCoinDisplay();
            ui.showToast('Free plan activated! 🎉', 'success');
            renderStoreView(); // Re-render to show current plan
        } catch (error) {
            ui.showToast('Error activating plan', 'error');
        }
        return;
    }

    // Paid plans - integrate with Stripe
    ui.showToast('Stripe integration coming soon! Contact support to upgrade.', 'info');
    
    // TODO: Implement Stripe Checkout
    // const stripe = await loadStripe(STRIPE_CONFIG.publishableKey);
    // const { error } = await stripe.redirectToCheckout({
    //     lineItems: [{ price: plan.stripePriceId, quantity: 1 }],
    //     mode: 'subscription',
    //     successUrl: `${window.location.origin}/?payment=success`,
    //     cancelUrl: `${window.location.origin}/?payment=canceled`,
    // });
}

// Initialize application
function init() {
    ErrorHandler.init();
    logger.info('App starting');

    const searchRateLimit = new RateLimit(5, 60000); // 5 searches per minute

    // Initialize authentication
    initAuth(async (user) => {
        logger.info('Auth state changed', { email: user?.email });

        // Set state FIRST before any UI updates
        state.currentUser = user;

        // Update auth UI
        ui.updateAuthUI(user, handleLogin, handleLogout);
        ui.updateCommentFormUI(user);

        if (user) {
            logger.info('User logged in', { email: user.email });
            
            // Initialize subscription for new users (gives them free plan)
            const coins = await initializeUserSubscription(user.uid, user.email);
            
            // Check if this is a brand new user (just got initialized)
            if (coins === 300) {
                // New user - show them subscription page
                logger.info('New user detected, showing subscription page');
                setTimeout(() => {
                    navigateTo('store');
                    ui.showToast('Welcome! Choose your plan to get started 🎉', 'success');
                }, 1000);
            }
            
            // Load user's coin balance
            await loadUserCredits();
        } else {
            logger.info('User logged out');
            state.userCredits = 0;
            updateCoinDisplay();
        }

        // Refresh user-dependent views
        if (state.currentView === 'library') {
            loadUserLibrary();
        }
        if (state.currentGuideId) {
            loadGuideById(state.currentGuideId);
        }
    });

    // Navigation event listeners
    ui.elements.siteTitleLink.addEventListener('click', (e) => {
        e.preventDefault();
        navigateTo('home');
    });

    ui.elements.allNavButtons.forEach(btn => btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        if (view) navigateTo(view);
    }));

    ui.elements.mobileMenuToggle.addEventListener('click', () => ui.toggleMobileMenu());
    ui.elements.homeCtaButton.addEventListener('click', () => navigateTo('search'));
    ui.elements.finalCtaButton.addEventListener('click', () => navigateTo('search'));
    
    // New modern landing page CTAs
    const howCtaButton = document.getElementById('how-cta-button');
    if (howCtaButton) {
        howCtaButton.addEventListener('click', () => navigateTo('search'));
    }

    // Search form submission
    ui.elements.searchForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        console.log('🔍 SEARCH FORM SUBMITTED');

        if (state.isGenerating) {
            ui.showToast('Please wait for current guide to finish', 'info');
            return;
        }

        if (!searchRateLimit.canMakeRequest(state.currentUser?.uid || 'anonymous')) {
            ui.showToast('Please wait before creating another guide', 'error');
            return;
        }

        try {
            const formData = new FormData(ui.elements.searchForm);
            const rawParams = {
                city: formData.get('city'),
                dish: formData.get('dish'),
                price: formData.get('price'),
                audience: formData.get('audience'),
                vibes: formData.getAll('vibe'),
                diets: formData.getAll('diet'),
            };
            console.log('📋 Raw form data:', rawParams);

            const validatedParams = InputValidator.validateSearchParams(rawParams);
            console.log('✅ Validated params:', validatedParams);

            // Determine coin cost based on guide type
            const hasFilters = validatedParams.dish ||
                              (validatedParams.price && validatedParams.price !== '') ||
                              (validatedParams.audience && validatedParams.audience !== '') ||
                              (validatedParams.vibes && validatedParams.vibes.length > 0) ||
                              (validatedParams.diets && validatedParams.diets.length > 0);

            const coinCost = hasFilters ? TOKEN_COSTS.FILTERED_SEARCH : TOKEN_COSTS.FULL_GUIDE;
            const actionType = hasFilters ? 'filtered_search' : 'full_guide';

            // Check coins and deduct before proceeding
            const canProceed = await checkCoinsAndProceed(coinCost, actionType);
            if (!canProceed) {
                return; // User redirected to login or store
            }

            state.isGenerating = true;
            updateButtonStates();

            console.log('🚀 Calling handleSearch...');
            await handleSearch(e, validatedParams);
        } catch (error) {
            logger.error('Search failed', error);
            ui.showToast('Search failed. Please try again.', 'error');
        } finally {
            state.isGenerating = false;
            updateButtonStates();
        }
    });

    // Find more button
    ui.elements.findMoreButton.addEventListener('click', async () => {
        // Check coins and deduct before proceeding
        const canProceed = await checkCoinsAndProceed(TOKEN_COSTS.FIND_MORE, 'find_more');
        if (!canProceed) {
            return; // User redirected to login or store
        }

        state.isGenerating = true;
        updateButtonStates();

        const params = { ...state.currentSearchParams };
        params.existingNames = (state.currentGuideData || []).map(r => r.name).join(', ');

        try {
            await callCloudFunction(params, true);
        } catch (err) {
            logger.error('Find more failed', err);
        } finally {
            state.isGenerating = false;
            updateButtonStates();
        }
    });

    // Other event listeners
    ui.elements.useLocationBtn.addEventListener('click', handleUseLocationClick);
    ui.elements.cityInput.addEventListener('input', () => ui.elements.locationMessage.classList.remove('visible'));
    ui.elements.newGuideButton.addEventListener('click', () => {
        state.currentGuideData = [];
        state.currentSearchParams = null;
        state.currentGuideId = null;
        ui.elements.searchForm.reset();
        location.hash = '';
        navigateTo('search');
    });

    ui.elements.shareButton.addEventListener('click', handleShareClick);
    ui.elements.likeButton.addEventListener('click', handleLikeClick);
    ui.elements.commentForm.addEventListener('submit', handleCommentSubmit);

    // Store buttons
    try {
        ui.elements.buyTokensButtons.forEach(btn => {
            btn.addEventListener('click', handleBuyTokens);
        });
    } catch (e) {
        // No store buttons found
    }

    // Initial setup
    navigateTo('home');
    parseUrlAndLoadGuide();
}

// Update button states based on current conditions
function updateButtonStates() {
    // During testing, ignore credit checks entirely; only block during active generation
    if (ui.elements.searchForm) {
        const submits = ui.elements.searchForm.querySelectorAll('button[type="submit"], .search-submit');
        submits.forEach(btn => {
            btn.disabled = !!state.isGenerating;
        });
    }

    if (ui.elements.findMoreButton) {
        ui.elements.findMoreButton.disabled = !!state.isGenerating;
    }
}

// Credit store simulation (user purchases credits)
function handleBuyTokens(event) {
    const button = event.currentTarget;
    if (button.dataset.processing === '1') return;

    button.dataset.processing = '1';
    const amount = parseInt(button.dataset.amount || '0', 10) || 0;
    const originalText = button.textContent;

    button.disabled = true;
    button.textContent = 'Processing...';

    setTimeout(async () => {
        // In real app: process payment, then add credits
        await addCredits(amount, 'Credit purchase');
        navigateTo('search');

        button.disabled = false;
        button.textContent = originalText;
        delete button.dataset.processing;
    }, 1000);
}

// URL parsing for direct guide links
function parseUrlAndLoadGuide() {
    const hash = window.location.hash.substring(1);
    if (!hash) return;

    const urlParams = new URLSearchParams(hash);
    const guideId = urlParams.get('guide');

    if (guideId) {
        loadGuideById(guideId);
    }
}

// SVG sanitizer for malformed viewBox attributes
function sanitizeSVGViewBoxes() {
    try {
        const svgs = Array.from(document.querySelectorAll('svg'));
        const re = /^\s*-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s*$/;
        svgs.forEach(svg => {
            const vb = svg.getAttribute('viewBox');
            if (!vb) return;
            if (!re.test(vb)) {
                const nums = (vb.match(/-?\d+(?:\.\d+)?/g) || []).slice(0,4);
                if (nums.length === 4) {
                    svg.setAttribute('viewBox', nums.join(' '));
                } else {
                    svg.setAttribute('viewBox', '0 0 24 24');
                }
            }
        });
    } catch (e) {
        logger.warn('SVG sanitizer failed', e);
    }
}

// Start the application
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        sanitizeSVGViewBoxes();
        init();
    });
} else {
    sanitizeSVGViewBoxes();
    init();
}

// Debug interface - safe functions only
window.debugApp = {
    getState: () => state,
    getCurrentUser,
    addCredits,
    loadUserCredits
};
