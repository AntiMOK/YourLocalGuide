import { db } from './firebase.js';
import {
    collection, query, where, getDocs, doc, setDoc,
    serverTimestamp, updateDoc, getDoc, documentId,
    orderBy, arrayRemove, runTransaction, increment
} from 'firebase/firestore';
import * as ui from './ui.js';
import { getState } from './main.js';
import { getCurrentUser } from './auth.js';
import { FIRESTORE_ENABLED } from './app-config.js';
import { logger } from './utils.js';

// --- GUIDE PERSISTENCE & CACHING (PRD Section 3.3) ---

// PRD: Normalize search parameters for caching
function normalizeSearchParams(params) {
    if (!params) return '';

    // Create a canonical representation
    const normalized = {
        city: (params.city || '').toLowerCase().trim(),
        dish: (params.dish || '').toLowerCase().trim(),
        price: params.price || '',
        audience: params.audience || '',
        vibes: (params.vibes || []).map(v => v.toLowerCase()).sort().join(','),
        diets: (params.diets || []).map(d => d.toLowerCase()).sort().join(',')
    };

    // Remove empty values and create consistent key
    const keyParts = [];
    if (normalized.city) keyParts.push(`city:${normalized.city}`);
    if (normalized.dish) keyParts.push(`dish:${normalized.dish}`);
    if (normalized.price) keyParts.push(`price:${normalized.price}`);
    if (normalized.audience) keyParts.push(`audience:${normalized.audience}`);
    if (normalized.vibes) keyParts.push(`vibes:${normalized.vibes}`);
    if (normalized.diets) keyParts.push(`diets:${normalized.diets}`);

    return keyParts.join('|');
}

// PRD: Check cache freshness based on category
function isCacheStale(guide) {
    if (!guide || !guide.createdAt) return true;

    const now = new Date();
    const createdAt = guide.createdAt.toDate();
    const ageInDays = (now - createdAt) / (1000 * 60 * 60 * 24);

    // PRD: Dynamic cache invalidation strategy
    const hasCategories = guide.data.some(restaurant => {
        const category = restaurant.category;
        if (category === 'Trending Spots') return ageInDays > 14; // 14 days for trending
        if (category === 'Best Of') return ageInDays > 60; // 2 months for Best Of
        if (category === 'Local Favorites' || category === 'Fine Dining') return ageInDays > 180; // 6 months
        return ageInDays > 30; // Default 30 days
    });

    return hasCategories;
}

// PRD: Save guide to database with metadata
export async function saveGuideToDatabase(params, guideData, guideType) {
    if (!FIRESTORE_ENABLED) {
        return null;
    }

    try {
        const currentUser = getCurrentUser();
        if (!currentUser) {
            logger.warn('No user logged in, cannot save guide');
            return null;
        }

        // PRD: Sanity check - don't save empty results
        if (!guideData || guideData.length === 0) {
            logger.info('Empty guide data, not saving');
            return null;
        }

        // Generate normalized cache key
        const cacheKey = normalizeSearchParams(params);

        // Generate a city image URL for the guide (Unsplash, fallback to 'travel')
        const city = params.city || 'travel';
        const cityImage = `https://source.unsplash.com/400x200/?${encodeURIComponent(city)},cityscape`;

        const guideDoc = {
            id: doc(collection(db, 'guides')).id, // Generate ID
            creatorId: currentUser.uid,
            createdAt: serverTimestamp(),
            params: params,
            data: guideData,
            guideType: guideType, // 'master', 'top10', or 'findMore'
            cacheKey: cacheKey,

            // PRD: Social stats
            likeCount: 0,
            commentCount: 0,
            shareCount: 0,

            // Metadata
            city: params.city,
            dish: params.dish || null,
            restaurantCount: guideData.length,
            cityImage: cityImage
        };

        const guidesRef = collection(db, 'guides');
        await setDoc(doc(guidesRef, guideDoc.id), guideDoc);

        logger.info('Guide saved to database', { guideId: guideDoc.id });
        return guideDoc.id;

    } catch (error) {
        logger.error('Error saving guide to database', error);
        throw error;
    }
}

// Diagnostic helper to verify Firestore connectivity and write permissions
export async function runFirestorePing() {
    if (!FIRESTORE_ENABLED) {
        logger.warn('Firestore disabled via config, ping skipped');
        return null;
    }

    try {
        const currentUser = getCurrentUser();
        const pingDocId = currentUser?.uid ? `ping-${currentUser.uid}` : 'ping-anonymous';
        const pingRef = doc(db, 'diagnostics', pingDocId);

        await setDoc(pingRef, {
            lastCheck: serverTimestamp(),
            status: 'ok',
            by: currentUser?.uid || 'anonymous',
            note: 'Manual connectivity smoke test'
        }, { merge: true });

        const pingSnap = await getDoc(pingRef);
        if (!pingSnap.exists()) {
            throw new Error('Ping document missing after write');
        }

        const pingData = pingSnap.data();
        logger.info('Firestore ping succeeded', pingData);
        return pingData;

    } catch (error) {
        logger.error('Firestore ping failed', error);
        throw error;
    }
}

// PRD: Check for cached guide
export async function checkForCachedGuide(params) {
    if (!FIRESTORE_ENABLED) {
        return null;
    }

    try {
        const cacheKey = normalizeSearchParams(params);
        if (!cacheKey) return null;

        const guidesRef = collection(db, 'guides');
        const q = query(
            guidesRef,
            where('cacheKey', '==', cacheKey),
            orderBy('createdAt', 'desc')
        );

        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            logger.info('No cached guide found');
            return null;
        }

        const latestDoc = querySnapshot.docs[0];
        const cachedGuide = latestDoc.data();

        // PRD: Check cache freshness
        if (isCacheStale(cachedGuide)) {
            logger.info('Cached guide is stale, will regenerate');
            return null;
        }

        logger.info('Using cached guide', { cacheKey, createdAt: cachedGuide.createdAt?.toDate?.() });
        return {
            id: latestDoc.id,
            ...cachedGuide
        };

    } catch (error) {
        logger.error('Error checking for cached guide', error);
        throw error;
    }
}

// PRD: Load guide by ID for shared URLs
export async function loadGuideById(guideId) {
    if (!FIRESTORE_ENABLED) {
        ui.showToast('Guide syncing is temporarily unavailable.', 'info');
        return;
    }

    try {
        if (!guideId) return;

        const guideRef = doc(db, 'guides', guideId);
        const guideSnap = await getDoc(guideRef);

        if (!guideSnap.exists()) {
            ui.showToast('Guide not found', 'error');
            return;
        }

        const guideData = guideSnap.data();
        logger.info('Loaded guide by ID', { guideId });

        // Update app state
        const state = getState();
        state.currentGuideData = guideData.data;
        state.currentSearchParams = guideData.params;
        state.currentGuideId = guideId;

        // Increment share count if accessed via shared URL
        if (window.location.hash.includes('guide=')) {
            incrementShareCount(guideId);
        }

        // Render the guide
        ui.updateView('search');
        ui.renderResults(guideData.data, guideData.params);
        ui.elements.searchPanel.hidden = true;
        ui.elements.resultsContainer.hidden = false;

        // Load social data
        try {
            await loadGuideSocialData(guideId);
            ui.elements.commentsSection.hidden = false;
        } catch (socialError) {
            logger.warn('Social data unavailable while loading guide', socialError);
            ui.elements.commentsSection.hidden = true;
        }

    } catch (error) {
        logger.error('Error loading guide by ID', error);
        ui.showToast('Failed to load guide', 'error');
    }
}

// Helper function to increment share count
async function incrementShareCount(guideId) {
    if (!FIRESTORE_ENABLED) {
        return;
    }

    try {
        const guideRef = doc(db, 'guides', guideId);
        await updateDoc(guideRef, {
            shareCount: increment(1)
        });
    } catch (error) {
        logger.error('Error incrementing share count', error);
    }
}

// Load social data for a guide (likes, comments)
export async function loadGuideSocialData(guideId) {
    if (!FIRESTORE_ENABLED) {
        return;
    }

    if (!guideId) {
        return;
    }

    try {
        const guideRef = doc(db, 'guides', guideId);
        const guideSnap = await getDoc(guideRef);

        if (guideSnap.exists()) {
            const guideData = guideSnap.data();
            const currentUser = getCurrentUser();

            // Check if user has liked this guide
            let isLiked = false;
            if (currentUser) {
                const likesRef = collection(db, 'guides', guideId, 'likes');
                const userLikeQuery = query(likesRef, where('userId', '==', currentUser.uid));
                const userLikeSnap = await getDocs(userLikeQuery);
                isLiked = !userLikeSnap.empty;
            }

            // Update UI with social data
            ui.updateLikeButtonUI(
                guideData.likeCount || 0,
                isLiked,
                currentUser,
                guideId
            );

            // Load and display comments
            await loadGuideComments(guideId);

            ui.elements.commentsSection.hidden = false;
        }
    } catch (error) {
        logger.error('Error loading guide social data', error);
        throw error;
    }
}

// Load comments for a guide
async function loadGuideComments(guideId) {
    if (!FIRESTORE_ENABLED) {
        ui.renderComments([]);
        return;
    }

    try {
        const commentsRef = collection(db, 'guides', guideId, 'comments');
        const commentsQuery = query(commentsRef, orderBy('createdAt', 'desc'));
        const commentsSnap = await getDocs(commentsQuery);

        const comments = [];
        commentsSnap.forEach(docSnap => {
            const data = docSnap.data();
            const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : data.createdAt || null;
            comments.push({
                id: docSnap.id,
                userName: data.userName || data.displayName || 'Anonymous',
                userAvatar: data.userAvatar || '',
                text: data.text || data.commentText || '',
                createdAt
            });
        });

        ui.renderComments(comments);
    } catch (error) {
        logger.error('Error loading comments', error);
        throw error;
    }
}

// --- TOKEN MANAGEMENT ---
export async function updateUserTokens(userId, amount, reason = 'Token update') {
    if (!FIRESTORE_ENABLED) {
        return false;
    }

    if (!userId || typeof amount !== 'number') {
        logger.error('Invalid parameters for token update', { userId, amount, reason });
        return false;
    }

    try {
        const userRef = doc(db, 'users', userId);

        // Use a transaction to ensure atomic updates
        const success = await runTransaction(db, async (transaction) => {
            const userDoc = await transaction.get(userRef);

            if (!userDoc.exists()) {
                logger.error('User document does not exist', { userId });
                return false;
            }

            const currentBalance = userDoc.data().tokenCount || 0; // PRD: use tokenCount
            const newBalance = Math.max(0, currentBalance + amount); // Prevent negative balances

            logger.info('Token update processed', {
                userId,
                currentBalance,
                amount,
                newBalance,
                reason
            });

            // Update user tokens
            transaction.update(userRef, {
                tokenCount: newBalance, // PRD: use tokenCount
                lastTokenUpdate: serverTimestamp()
            });

            // Log the transaction
            const transactionRef = doc(collection(db, 'token_transactions'));
            transaction.set(transactionRef, {
                userId,
                amount,
                type: amount > 0 ? 'credit' : 'debit',
                timestamp: serverTimestamp(),
                description: reason,
                balanceBefore: currentBalance,
                balanceAfter: newBalance
            });

            return true;
        });

        return success;
    } catch (error) {
        logger.error('Error updating tokens', error);
        return false;
    }
}

// --- DATABASE (FIRESTORE) ---

export async function loadUserLibrary() {
    if (!FIRESTORE_ENABLED) {
        ui.renderLibrary([], false);
        return;
    }

    if (ui.elements.libraryContent) {
        ui.elements.libraryContent.innerHTML = '<div class="loader"></div>';
    }
    const currentUser = getCurrentUser();

    if (!currentUser) {
        ui.renderLibrary([], false);
        return;
    }

    try {
        const userDocRef = doc(db, 'users', currentUser.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (!userDocSnap.exists()) {
            ui.renderLibrary([], true);
            return;
        }
        const userData = userDocSnap.data();
        const guideIds = userData?.library || [];

        if (guideIds.length === 0) {
            ui.renderLibrary([], true);
            return;
        }

        const guidesQuery = query(collection(db, 'guides'), where(documentId(), 'in', guideIds));
        const guidesSnapshot = await getDocs(guidesQuery);
        const libraryGuides = guidesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        libraryGuides.sort((a, b) => guideIds.indexOf(b.id) - guideIds.indexOf(a.id));

        ui.renderLibrary(libraryGuides, true);
        addCardEventListeners();
    } catch (error) {
        logger.error('Error loading library', error);
        ui.elements.libraryContent.innerHTML = `<div class="error-message"><p>Could not load your library.</p></div>`;
    }
}

// Load all community guides (Local Guides page)
export async function loadAllGuides() {
    if (!FIRESTORE_ENABLED) {
        logger.info('Firestore disabled, showing empty state');
        ui.renderAllGuides([]);
        return;
    }

    if (!ui.elements.exploreContent) {
        logger.error('exploreContent element not found!');
        return;
    }

    ui.elements.exploreContent.innerHTML = '<div class="loader"></div>';
    
    try {
        logger.info('Fetching all guides from Firestore...');
        const guidesQuery = query(collection(db, 'guides'), orderBy('createdAt', 'desc'));
        const guidesSnapshot = await getDocs(guidesQuery);
        const allGuides = guidesSnapshot.docs.map(doc => {
            const data = doc.data();
            logger.info('Guide data:', { id: doc.id, city: data.params?.city, creatorId: data.creatorId });
            return { id: doc.id, ...data };
        });
        
        logger.info('✅ Successfully loaded all guides', { count: allGuides.length });
        ui.renderAllGuides(allGuides);
        addCardEventListeners();
    } catch (error) {
        logger.error('❌ Error loading all guides', error);
        ui.elements.exploreContent.innerHTML = `
            <div class="guides-empty">
                <div class="guides-empty-icon">⚠️</div>
                <h4>Could not load guides</h4>
                <p>Error: ${error.message}</p>
            </div>
        `;
    }
}

// Load user's personal guides (My Guides page)
export async function loadMyGuides() {
    if (!FIRESTORE_ENABLED) {
        logger.info('Firestore disabled, showing empty state');
        ui.renderMyGuides([], null);
        return;
    }

    if (!ui.elements.myGuidesContent) {
        logger.error('myGuidesContent element not found!');
        return;
    }

    const currentUser = getCurrentUser();
    
    if (!currentUser) {
        logger.info('No user logged in');
        ui.renderMyGuides([], null);
        return;
    }

    ui.elements.myGuidesContent.innerHTML = '<div class="loader"></div>';
    
    try {
        logger.info('Fetching my guides from Firestore...', { userId: currentUser.uid });
        const myGuidesQuery = query(
            collection(db, 'guides'), 
            where('creatorId', '==', currentUser.uid),
            orderBy('createdAt', 'desc')
        );
        const myGuidesSnapshot = await getDocs(myGuidesQuery);
        const myGuides = myGuidesSnapshot.docs.map(doc => {
            const data = doc.data();
            logger.info('My guide data:', { id: doc.id, city: data.params?.city });
            return { id: doc.id, ...data };
        });
        
        logger.info('✅ Successfully loaded my guides', { count: myGuides.length });
        ui.renderMyGuides(myGuides, currentUser);
        addCardEventListeners();
    } catch (error) {
        logger.error('❌ Error loading my guides', error);
        ui.elements.myGuidesContent.innerHTML = `
            <div class="guides-empty">
                <div class="guides-empty-icon">⚠️</div>
                <h4>Could not load your guides</h4>
                <p>Error: ${error.message}</p>
            </div>
        `;
    }
}

function addCardEventListeners() {
    document.querySelectorAll('.view-guide-btn, .library-card-info').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const guideId = e.currentTarget.dataset.id;
            loadGuideById(guideId);
        });
    });

    document.querySelectorAll('.delete-guide-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const guideId = e.currentTarget.dataset.id;
            const currentUser = getCurrentUser();
            if (confirm('Are you sure you want to remove this guide from your library?')) {
                try {
                    const userRef = doc(db, 'users', currentUser.uid);
                    await updateDoc(userRef, {
                        library: arrayRemove(guideId)
                    });
                    loadUserLibrary();
                } catch (error) {
                    logger.error('Error removing guide from library', error);
                    alert('Could not remove guide. Please try again.');
                }
            }
        });
    });
}

// PRD Section 3.4.1: Like System with Scalable Database Model
export async function handleLikeClick() {
    if (!FIRESTORE_ENABLED) {
        ui.showToast('Likes are temporarily disabled.', 'info');
        return;
    }

    const state = getState();
    const currentUser = getCurrentUser();
    if (!state.currentGuideId) {
        ui.showToast('Save this guide before liking it.', 'info');
        return;
    }

    if (!currentUser) {
        ui.showToast('Please log in to like guides.', 'error');
        return;
    }

    ui.elements.likeButton.disabled = true;

    const guideRef = doc(db, 'guides', state.currentGuideId);
    const likesCollectionRef = collection(db, 'guides', state.currentGuideId, 'likes');
    const userLikeRef = doc(likesCollectionRef, currentUser.uid);

    try {
        await runTransaction(db, async (transaction) => {
            const guideDoc = await transaction.get(guideRef);
            const userLikeDoc = await transaction.get(userLikeRef);

            if (!guideDoc.exists()) throw 'Guide does not exist!';

            const currentLikeCount = guideDoc.data()?.likeCount || 0;
            let newLikeCount;
            let newIsLiked;

            if (userLikeDoc.exists()) {
                // PRD: Unlike - remove from subcollection and decrement count
                transaction.delete(userLikeRef);
                newLikeCount = Math.max(0, currentLikeCount - 1);
                newIsLiked = false;
            } else {
                // PRD: Like - add to subcollection and increment count
                transaction.set(userLikeRef, {
                    userId: currentUser.uid,
                    timestamp: serverTimestamp()
                });
                newLikeCount = currentLikeCount + 1;
                newIsLiked = true;
            }

            // PRD: Atomically update likeCount on guide document
            transaction.update(guideRef, { likeCount: newLikeCount });
            state.isCurrentGuideLiked = newIsLiked;
            ui.updateLikeButtonUI(newLikeCount, newIsLiked, currentUser, state.currentGuideId);
        });

        logger.info('Like status updated', {
            guideId: state.currentGuideId,
            isLiked: state.isCurrentGuideLiked
        });

    } catch (error) {
        logger.error('Error handling like', error);
        // PRD: Error handling with non-intrusive toast
        ui.showToast('Could not save like. Please try again.', 'error');

        // Revert UI state on error
        const currentState = state.isCurrentGuideLiked;
        const currentCount = parseInt(ui.elements.likeCountEl.textContent) || 0;
        ui.updateLikeButtonUI(currentCount, !currentState, currentUser, state.currentGuideId);

    } finally {
        ui.elements.likeButton.disabled = !currentUser;
    }
}

// PRD Section 3.4.2: Comment System with Moderation
export async function loadAndRenderComments(guideId) {
    if (!FIRESTORE_ENABLED) {
        ui.renderComments([]);
        return;
    }

    ui.elements.commentsSection.hidden = false;
    ui.updateCommentFormUI(getCurrentUser());
    ui.elements.commentsList.innerHTML = '<div class="loader"></div>';

    try {
        const commentsRef = collection(db, 'guides', guideId, 'comments');
        const q = query(commentsRef, orderBy('createdAt', 'desc'));
        const commentsSnapshot = await getDocs(q);

        const comments = commentsSnapshot.docs.map(docSnap => {
            const data = docSnap.data();
            const createdAt = data.createdAt?.toDate ? data.createdAt.toDate() : data.createdAt || null;
            return {
                id: docSnap.id,
                userName: data.userName || data.displayName || 'Anonymous',
                userAvatar: data.userAvatar || '',
                text: data.text || data.commentText || '',
                createdAt
            };
        });

        ui.renderComments(comments);
    } catch (e) {
        logger.error('Error loading comments', e);
        ui.elements.commentsList.innerHTML = `<p class="error-message">Could not load comments.</p>`;
    }
}

export async function handleCommentSubmit(event) {
    event.preventDefault();
    if (!FIRESTORE_ENABLED) {
        ui.showToast('Comments are temporarily disabled.', 'info');
        return;
    }

    const state = getState();
    const currentUser = getCurrentUser();

    // PRD: Authentication required for posting comments
    if (!currentUser || !state.currentGuideId) {
        ui.showToast('Please log in to post a comment.', 'error');
        return;
    }

    const commentText = ui.elements.commentInput.value.trim();
    if (!commentText) {
        ui.showToast('Please enter a comment.', 'error');
        return;
    }

    ui.elements.commentSubmitBtn.disabled = true;

    try {
        // PRD: Comments stored in subcollection with required fields
        const commentsRef = collection(db, 'guides', state.currentGuideId, 'comments');
        const guideRef = doc(db, 'guides', state.currentGuideId);

        const newComment = {
            userId: currentUser.uid,
            userName: currentUser.displayName || 'Anonymous',
            userAvatar: currentUser.photoURL || '',
            text: commentText,
            createdAt: serverTimestamp(),
            flagCount: 0 // PRD: Initialize flag count for moderation
        };

        // PRD: Use transaction to atomically add comment and update count
        await runTransaction(db, async (transaction) => {
            const guideDoc = await transaction.get(guideRef);
            if (!guideDoc.exists()) throw 'Guide does not exist!';

            // Add comment to subcollection
            const newCommentRef = doc(commentsRef);
            transaction.set(newCommentRef, newComment);

            // PRD: Update commentCount on parent guide document
            const currentCommentCount = guideDoc.data()?.commentCount || 0;
            transaction.update(guideRef, {
                commentCount: currentCommentCount + 1
            });
        });

        // Clear form and reload comments
        ui.elements.commentInput.value = '';
        await loadAndRenderComments(state.currentGuideId);

        ui.showToast('Comment posted successfully!', 'success');

    } catch (error) {
        logger.error('Error posting comment', error);
        ui.showToast('Failed to post comment. Please try again.', 'error');
    } finally {
        ui.elements.commentSubmitBtn.disabled = false;
    }
}

// PRD Section 3.4.2: Comment Flagging for Moderation
export async function flagComment(commentId, guideId) {
    if (!FIRESTORE_ENABLED) {
        ui.showToast('Comment moderation is currently disabled.', 'info');
        return;
    }

    const currentUser = getCurrentUser();
    if (!currentUser) {
        ui.showToast('Please log in to flag comments.', 'error');
        return;
    }

    try {
        const commentRef = doc(db, 'guides', guideId, 'comments', commentId);

        // PRD: Atomically increment flagCount
        await updateDoc(commentRef, {
            flagCount: increment(1)
        });

        logger.info('Comment flagged for moderation', { commentId, guideId, userId: currentUser.uid });
        ui.showToast('Comment flagged for review.', 'info');

    } catch (error) {
        logger.error('Error flagging comment', error);
        ui.showToast('Could not flag comment. Please try again.', 'error');
    }
}

// PRD Section 3.4.2: User Controls - Edit/Delete Own Comments
export async function deleteComment(commentId, guideId) {
    if (!FIRESTORE_ENABLED) {
        ui.showToast('Comments are temporarily disabled.', 'info');
        return;
    }

    const currentUser = getCurrentUser();
    if (!currentUser) return;

    try {
        const commentRef = doc(db, 'guides', guideId, 'comments', commentId);
        const guideRef = doc(db, 'guides', guideId);

        // PRD: Use transaction to delete comment and update count
        await runTransaction(db, async (transaction) => {
            const commentDoc = await transaction.get(commentRef);
            const guideDoc = await transaction.get(guideRef);

            if (!commentDoc.exists()) throw 'Comment does not exist!';
            if (!guideDoc.exists()) throw 'Guide does not exist!';

            // Verify user owns the comment
            if (commentDoc.data().userId !== currentUser.uid) {
                throw 'You can only delete your own comments!';
            }

            // Delete comment and update count
            transaction.delete(commentRef);
            const currentCommentCount = guideDoc.data()?.commentCount || 0;
            transaction.update(guideRef, {
                commentCount: Math.max(0, currentCommentCount - 1)
            });
        });

        // Reload comments to reflect deletion
        await loadAndRenderComments(guideId);
        ui.showToast('Comment deleted successfully.', 'success');

    } catch (error) {
        logger.error('Error deleting comment', error);
        ui.showToast(error.toString() || 'Could not delete comment.', 'error');
    }
}

// --- COIN/SUBSCRIPTION MANAGEMENT ---

// Get user's coin balance
export async function getUserCoins(userId) {
    if (!FIRESTORE_ENABLED || !userId) return 0;

    try {
        const userRef = doc(db, 'users', userId);
        const userDoc = await getDoc(userRef);
        
        if (userDoc.exists()) {
            const userData = userDoc.data();
            return userData.coins || 0;
        }
        
        return 0;
    } catch (error) {
        logger.error('Error getting user coins', error);
        return 0;
    }
}

// Initialize new user with free plan
export async function initializeUserSubscription(userId, userEmail) {
    if (!FIRESTORE_ENABLED || !userId) return;

    try {
        const userRef = doc(db, 'users', userId);
        const userDoc = await getDoc(userRef);

        // Only initialize if user doesn't exist or hasn't been initialized
        if (!userDoc.exists() || !userDoc.data().subscriptionInitialized) {
            await setDoc(userRef, {
                email: userEmail,
                coins: 300, // Free plan starting coins
                subscription: 'free',
                subscriptionInitialized: true,
                createdAt: serverTimestamp(),
                lastRefillDate: serverTimestamp(),
                library: []
            }, { merge: true });

            logger.info('User subscription initialized', { userId, plan: 'free' });
            return 300;
        }

        return userDoc.data().coins || 0;
    } catch (error) {
        logger.error('Error initializing user subscription', error);
        return 0;
    }
}

// Deduct coins for guide generation
export async function deductCoins(userId, amount, actionType) {
    if (!FIRESTORE_ENABLED || !userId) {
        throw new Error('User not authenticated');
    }

    try {
        const userRef = doc(db, 'users', userId);
        
        await runTransaction(db, async (transaction) => {
            const userDoc = await transaction.get(userRef);
            
            if (!userDoc.exists()) {
                throw new Error('User not found');
            }

            const currentCoins = userDoc.data().coins || 0;

            if (currentCoins < amount) {
                throw new Error('INSUFFICIENT_COINS');
            }

            // Deduct coins
            transaction.update(userRef, {
                coins: currentCoins - amount,
                lastUsed: serverTimestamp()
            });

            // Log transaction
            const transactionRef = doc(collection(db, 'users', userId, 'transactions'));
            transaction.set(transactionRef, {
                type: 'deduct',
                amount: amount,
                actionType: actionType,
                timestamp: serverTimestamp(),
                balanceAfter: currentCoins - amount
            });
        });

        logger.info('Coins deducted', { userId, amount, actionType });
        return true;

    } catch (error) {
        if (error.message === 'INSUFFICIENT_COINS') {
            throw error;
        }
        logger.error('Error deducting coins', error);
        throw new Error('Failed to process coin transaction');
    }
}

// Update user subscription (called after Stripe payment)
export async function updateUserSubscription(userId, planId, coins) {
    if (!FIRESTORE_ENABLED || !userId) return;

    try {
        const userRef = doc(db, 'users', userId);
        
        await updateDoc(userRef, {
            subscription: planId,
            coins: coins,
            lastRefillDate: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        logger.info('User subscription updated', { userId, planId, coins });
        return true;

    } catch (error) {
        logger.error('Error updating user subscription', error);
        throw error;
    }
}

// --- LIBRARY MANAGEMENT ---
