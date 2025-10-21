import { httpsCallable } from 'firebase/functions';
import { functions, db } from './firebase.js';
import { doc, setDoc, arrayUnion, updateDoc, increment } from 'firebase/firestore';
import { saveGuideToDatabase, checkForCachedGuide, loadGuideSocialData } from './firestore.js';
import * as ui from './ui.js';
import { getCurrentUser } from './auth.js';
import { getState } from './main.js';
import { logger, InputValidator } from './utils.js';
import { FIRESTORE_ENABLED } from './app-config.js';

const featureHealth = {
    cache: { disabled: false, warned: false },
    persistence: { disabled: false, warned: false },
    social: { disabled: false, warned: false },
};

function reportFeatureIssue(featureKey, error, toastMessage, toastType = 'info') {
    const feature = featureHealth[featureKey];
    if (!feature) {
        logger.error(`Unknown feature key "${featureKey}"`, error);
        return;
    }

    feature.disabled = true;
    logger.error(`Disabling ${featureKey} feature for this session`, error);

    if (!feature.warned && toastMessage) {
        ui.showToast(toastMessage, toastType);
        feature.warned = true;
    }
}

function resetSocialUI() {
    ui.updateLikeButtonUI(0, false, getCurrentUser(), null);
    ui.elements.commentsSection.hidden = true;
}

async function loadSocialDataIfAvailable(guideId) {
    if (!FIRESTORE_ENABLED || featureHealth.social.disabled || !guideId) {
        return;
    }

    try {
        await loadGuideSocialData(guideId);
    } catch (error) {
        reportFeatureIssue('social', error, 'Unable to load likes and comments right now.', 'info');
        resetSocialUI();
    }
}

export async function handleSearch(event, validatedParams = null) {
    event?.preventDefault();
    console.log('🎯 handleSearch called with params:', validatedParams);

    const state = getState();

    try {
        const params = validatedParams ?? InputValidator.validateSearchParams({
            city: ui.elements.cityInput?.value || '',
            dish: ui.elements.searchForm?.elements?.dish?.value || '',
            price: ui.elements.searchForm?.elements?.price?.value || '',
            audience: ui.elements.searchForm?.elements?.audience?.value || '',
            vibes: Array.from(
                ui.elements.searchForm?.querySelectorAll('input[name="vibe"]:checked') || []
            ).map(input => input.value),
            diets: Array.from(
                ui.elements.searchForm?.querySelectorAll('input[name="diet"]:checked') || []
            ).map(input => input.value)
        });

        state.currentSearchParams = params;

        let cachedGuide = null;
        // Check cache first to avoid regenerating the same guide
        if (FIRESTORE_ENABLED && !featureHealth.cache.disabled) {
            try {
                cachedGuide = await checkForCachedGuide(params);
                console.log('📦 Cache result:', cachedGuide ? 'FOUND' : 'NOT FOUND');
            } catch (cacheError) {
                console.log('❌ Cache error:', cacheError);
                reportFeatureIssue('cache', cacheError, 'Guide cache unavailable; generating a fresh guide instead.');
            }
        }

        if (cachedGuide) {
            console.log('✨ Using cached guide:', cachedGuide.id);
            state.currentGuideId = cachedGuide.id;
            state.currentGuideData = cachedGuide.data;
            state.currentSearchParams = cachedGuide.params || params;

            ui.elements.resultsContainer.hidden = false;
            ui.renderResults(state.currentGuideData, state.currentSearchParams);
            ui.elements.shareButton.disabled = !state.currentGuideId;
            ui.elements.findMoreButton.hidden = false;

            if (!featureHealth.social.disabled) {
                await loadSocialDataIfAvailable(state.currentGuideId);
            } else {
                resetSocialUI();
            }

            location.hash = `#guide=${state.currentGuideId}`;
            return;
        }

        console.log('🌟 No cache, calling Cloud Function...');
        await callCloudFunction(params, false);
    } catch (error) {
        logger.error('Search failed', error);
        const message = error instanceof Error ? error.message : 'An unknown error occurred.';
        ui.elements.guideContent.innerHTML = `<div class="error-message"><h3>Oops!</h3><p>${message}</p></div>`;
        ui.elements.resultsContainer.hidden = false;
        ui.elements.findMoreButton.hidden = true;
        ui.elements.shareButton.disabled = true;
        resetSocialUI();
    }
}

export async function callCloudFunction(params, isFindingMore) {
    const state = getState();
    ui.elements.findMoreButton.hidden = true;
    ui.elements.findMoreButton.disabled = false;
    ui.elements.findMoreButton.querySelector('span').textContent = 'Find More';
    ui.updateLikeButtonUI(0, false, getCurrentUser(), null);

    if (!isFindingMore) {
        // Show progressive loading UI
        ui.showProgressiveLoader();
        ui.elements.guideTitleEl.textContent = '';
        ui.elements.guideDescriptionEl.textContent = '';
        ui.elements.resultsContainer.hidden = false;
        ui.elements.commentsSection.hidden = true;
        state.currentGuideData = [];
        state.currentGuideId = null;
        ui.elements.shareButton.disabled = true;
    } else {
        ui.elements.findMoreButton.disabled = true;
        ui.elements.findMoreButton.querySelector('span').textContent = 'Searching...';
    }

    // Set timeout to match server timeout (540 seconds = 9 minutes)
    const generateGuide = httpsCallable(functions, 'generateGuide', {
        timeout: 540000  // 9 minutes in milliseconds
    });

    try {
        logger.info('Calling Cloud Function generateGuide', { params, isFindingMore });
        const result = await generateGuide({ params, isFindingMore });
        logger.info('Cloud Function response received', { dataLength: result.data?.length });
        const data = result.data;

        if (!Array.isArray(data) || data.length === 0) {
            logger.error('Empty or invalid response from Cloud Function', { data });
            throw new Error('Received an empty response from the server.');
        }
        
        logger.info('Processing guide data', { restaurantCount: data.length, firstRestaurant: data[0]?.name });

        if (isFindingMore) {
            state.currentGuideData.push(...data);

            if (FIRESTORE_ENABLED && state.currentGuideId && !featureHealth.persistence.disabled) {
                try {
                    const guideRef = doc(db, 'guides', state.currentGuideId);
                    await updateDoc(guideRef, { data: state.currentGuideData });
                } catch (updateError) {
                    reportFeatureIssue('persistence', updateError, 'Unable to update your saved guide.', 'error');
                    featureHealth.social.disabled = true;
                    resetSocialUI();
                }
            }

            ui.renderResults(state.currentGuideData, state.currentSearchParams);
        } else {
            state.currentGuideData = data;
            state.currentGuideId = null;

            const hasFilters = params.dish ||
                (params.price && params.price !== '') ||
                (params.audience && params.audience !== '') ||
                (params.vibes && params.vibes.length > 0) ||
                (params.diets && params.diets.length > 0);
            const guideType = hasFilters ? 'top10' : 'master';

            if (FIRESTORE_ENABLED && !featureHealth.persistence.disabled) {
                try {
                    const newGuideId = await saveGuideToDatabase(params, state.currentGuideData, guideType);
                    if (newGuideId) {
                        state.currentGuideId = newGuideId;
                        location.hash = `#guide=${newGuideId}`;

                        const currentUser = getCurrentUser();
                        if (currentUser) {
                            const userRef = doc(db, 'users', currentUser.uid);
                            await setDoc(userRef, { library: arrayUnion(newGuideId) }, { merge: true });
                        }
                    } else {
                        ui.showToast('Sign in to save and share guides.', 'info');
                    }
                } catch (persistenceError) {
                    reportFeatureIssue('persistence', persistenceError, 'Unable to save guides right now. Showing fresh results only.', 'error');
                    featureHealth.social.disabled = true;
                    resetSocialUI();
                }
            }

            if (!state.currentGuideId) {
                location.hash = '';
            }

            // Complete the progressive loader before showing results
            ui.completeProgressiveLoader();
            
            // Small delay to show completion state
            await new Promise(resolve => setTimeout(resolve, 500));

            ui.renderResults(state.currentGuideData, params);

            if (state.currentGuideId && !featureHealth.social.disabled) {
                await loadSocialDataIfAvailable(state.currentGuideId);
            } else {
                resetSocialUI();
            }
        }

        ui.elements.shareButton.disabled = !state.currentGuideId;
        ui.elements.findMoreButton.hidden = false;
    } catch (error) {
        logger.error('Cloud function error', error);
        if (isFindingMore) {
            ui.showToast('Failed to find more restaurants. Please try again.', 'error');
        }
        throw error;
    } finally {
        if (isFindingMore) {
            ui.elements.findMoreButton.disabled = false;
            ui.elements.findMoreButton.querySelector('span').textContent = 'Find More';
            ui.elements.findMoreButton.hidden = false;
        }
    }
}

export function handleUseLocationClick() {
    ui.elements.locationMessage.classList.remove('visible');

    if (navigator.geolocation) {
        const originalContent = ui.elements.useLocationBtn.innerHTML;
        ui.elements.useLocationBtn.disabled = true;
        ui.elements.useLocationBtn.innerHTML = '<div class="loader-small"></div>';

        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const { latitude, longitude } = position.coords;
                let cityName = 'Current Location';
                try {
                    const response = await fetch(
                        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
                    );
                    const data = await response.json();
                    cityName = data.address.city || data.address.town || data.address.village || 'Current Location';
                } catch (error) {
                    console.error('Reverse geocoding fetch failed:', error);
                }

                ui.elements.cityInput.value = cityName;
                ui.elements.locationMessage.textContent = `📍 Location set to ${cityName}.`;
                ui.elements.locationMessage.classList.add('visible');

                ui.elements.useLocationBtn.disabled = false;
                ui.elements.useLocationBtn.innerHTML = originalContent;
            },
            (error) => {
                console.error('Geolocation error:', error);
                alert('Could not get your location. Please ensure location services are enabled.');
                ui.elements.useLocationBtn.disabled = false;
                ui.elements.useLocationBtn.innerHTML = originalContent;
            }
        );
    } else {
        alert('Geolocation is not supported by your browser.');
    }
}

function generateShareUrl() {
    const s = getState();
    const cleanUrl = new URL(window.location.href);
    cleanUrl.search = '';
    cleanUrl.hash = s.currentGuideId ? `guide=${s.currentGuideId}` : '';
    return cleanUrl.toString();
}

// PRD Section 3.4.3: Sharing with Analytics and URL Generation
export async function handleShareClick() {
    const state = getState();
    if (!state.currentGuideId) {
        ui.showToast('Save this guide before sharing it.', 'info');
        return;
    }

    if (featureHealth.persistence.disabled) {
        ui.showToast('Sharing is disabled until Firestore access is restored.', 'error');
        return;
    }

    const shareUrl = generateShareUrl();
    const shareData = {
        title: `Restaurant Guide for ${state.currentSearchParams?.city || 'a cool city'}`,
        text: 'Check out this amazing restaurant guide I discovered!',
        url: shareUrl,
    };

    try {
        // PRD: Increment shareCount for analytics
        await incrementShareCount(state.currentGuideId);

        // PRD: Use Web Share API with fallback to clipboard
        if (navigator.share) {
            await navigator.share(shareData);
            ui.showToast('Guide shared successfully!', 'success');
        } else {
            await navigator.clipboard.writeText(shareData.url);

            // PRD: Visual feedback for clipboard copy
            const originalText = ui.elements.shareButton.querySelector('span').textContent;
            ui.elements.shareButton.querySelector('span').textContent = 'Link Copied!';
            ui.elements.shareButton.disabled = true;

            setTimeout(() => {
                ui.elements.shareButton.querySelector('span').textContent = originalText;
                ui.elements.shareButton.disabled = false;
            }, 2000);

            ui.showToast('Link copied to clipboard!', 'success');
        }

    } catch (error) {
        logger.error('Share failed', error);
        ui.showToast('Failed to share guide. Please try again.', 'error');
    }
}

// Helper function to increment share count
async function incrementShareCount(guideId) {
    if (!FIRESTORE_ENABLED || featureHealth.persistence.disabled) {
        return;
    }

    try {
        const guideRef = doc(db, 'guides', guideId);
        await updateDoc(guideRef, {
            shareCount: increment(1)
        });
        logger.info(`Share count incremented for guide ${guideId}`);
    } catch (error) {
        reportFeatureIssue('persistence', error, null);
        featureHealth.social.disabled = true;
        resetSocialUI();
    }
}

// NOTE: The "find more" flow should be triggered by the UI layer (main.js)
// which will call callCloudFunction(params, true) and supply params.existingNames.
