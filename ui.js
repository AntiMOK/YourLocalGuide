import { logger } from './utils.js';

// --- DOM ELEMENT SELECTORS ---
export const elements = {
    homeView: document.getElementById('home-view'),
    searchView: document.getElementById('search-view'),
    libraryView: document.getElementById('library-view'),
    exploreView: document.getElementById('explore-view'),
    myGuidesView: document.getElementById('my-guides-view'),
    storeView: document.getElementById('store-view'),
    siteTitleLink: document.querySelector('.site-title-link'),
    allNavButtons: document.querySelectorAll('.nav-button'),
    authContainer: document.getElementById('auth-container'),
    mobileAuthContainer: document.getElementById('mobile-auth-container'),
    searchForm: document.getElementById('search-form'),
    searchPanel: document.getElementById('search-panel'),
    resultsContainer: document.getElementById('results-container'),
    guideContent: document.getElementById('guide-content'),
    guideTitleEl: document.getElementById('guide-title'),
    guideDescriptionEl: document.getElementById('guide-description'),
    libraryContent: document.getElementById('library-content'),
    exploreContent: document.getElementById('explore-content'),
    myGuidesContent: document.getElementById('my-guides-content'),
    useLocationBtn: document.getElementById('use-location-btn'),
    cityInput: document.getElementById('city-input'),
    locationMessage: document.getElementById('location-message'),
    newGuideButton: document.getElementById('new-guide-button'),
    shareButton: document.getElementById('share-button'),
    findMoreButton: document.getElementById('find-more-button'),
    likeButton: document.getElementById('like-button'),
    likeCountEl: document.getElementById('like-count'),
    commentsSection: document.getElementById('comments-section'),
    commentsList: document.getElementById('comments-list'),
    commentForm: document.getElementById('comment-form'),
    commentInput: document.getElementById('comment-input'),
    commentSubmitBtn: document.getElementById('comment-submit-btn'),
    commentUserAvatar: document.getElementById('comment-user-avatar'),
    commentLoginPrompt: document.getElementById('comment-login-prompt'),
    mobileMenuToggle: document.getElementById('mobile-menu-toggle'),
    mobileNavContainer: document.getElementById('mobile-nav-container'),
    homeCtaButton: document.getElementById('home-cta-button'),
    finalCtaButton: document.getElementById('final-cta-button'),
    tokenContainer: document.getElementById('token-container'),
    subscriptionPackages: document.getElementById('subscription-packages'),
    buyTokensButtons: document.querySelectorAll('.buy-tokens-btn'),
};

const viewElements = {
    home: elements.homeView,
    search: elements.searchView,
    library: elements.libraryView,
    explore: elements.exploreView,
    'my-guides': elements.myGuidesView,
    store: elements.storeView,
};

function setEmptyMessage(container, message) {
    container.innerHTML = `<p class="empty-library-message">${message}</p>`;
}

// --- UI & RENDERING FUNCTIONS ---

export function toggleMobileMenu(forceClose = false) {
    const isExpanded = elements.mobileMenuToggle.getAttribute('aria-expanded') === 'true';
    if (forceClose || isExpanded) {
        elements.mobileMenuToggle.setAttribute('aria-expanded', 'false');
        elements.mobileNavContainer.classList.remove('open');
        document.body.classList.remove('no-scroll');
    } else {
        elements.mobileMenuToggle.setAttribute('aria-expanded', 'true');
        elements.mobileNavContainer.classList.add('open');
        document.body.classList.add('no-scroll');
    }
}

export function updateView(view) {
    Object.keys(viewElements).forEach(key => {
        const el = viewElements[key];
        if (el) el.hidden = key !== view;
    });

    elements.allNavButtons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === view);
    });

    if (view === 'search') {
        elements.resultsContainer.hidden = true;
        elements.searchPanel.removeAttribute('hidden');
    }
}

export function renderResults(data, searchParams) {
    elements.guideContent.innerHTML = '';

    // Check if this is a Top 10 guide (has dish parameter)
    const isTop10Guide = searchParams?.dish;

    // Set main guide title and description
    if (isTop10Guide) {
        elements.guideTitleEl.textContent = `Top 10 ${searchParams.dish} in ${searchParams.city}`;
        const dishDescription = [
            'Our curated list of the absolute best places to find',
            `${searchParams.dish}.`
        ].join(' ');
        elements.guideDescriptionEl.textContent = dishDescription;
    } else {
        elements.guideTitleEl.textContent = `Your Custom Guide to ${searchParams?.city}`;
        elements.guideDescriptionEl.textContent = [
            'A personalized selection of top restaurants',
            'based on your preferences.'
        ].join(' ');
    }

    // For Top 10 guides, render as a single numbered list
    if (isTop10Guide) {
        const categoryEl = document.createElement('div');
        categoryEl.className = 'result-category';
        categoryEl.innerHTML = `<h3>Top 10 ${searchParams.dish}</h3>`;
        const restaurantGrid = document.createElement('div');
        restaurantGrid.className = 'restaurant-grid';
        
        // Render all restaurants with numbers 1-10
        data.forEach((resto, index) => {
            const card = createRestaurantCard(resto, searchParams.city, index + 1);
            restaurantGrid.appendChild(card);
        });
        
        categoryEl.appendChild(restaurantGrid);
        elements.guideContent.appendChild(categoryEl);
        return;
    }

    // For Master guides, use the category-based layout
    const bestOfRestaurants = data.filter(resto => resto.is_best_of);
    const otherRestaurants = data.filter(resto => !resto.is_best_of);

    // Group other restaurants by category
    const groupedByCategory = otherRestaurants.reduce((acc, resto) => {
        (acc[resto.category] = acc[resto.category] || []).push(resto);
        return acc;
    }, {});

    const renderOrder = [
        'Trending Spots',
        'Local Favorites',
        'Fine Dining',
        'Best Cocktail Bars'
    ];

    // Add any other unexpected categories from the data to the end of the order
    Object.keys(groupedByCategory).forEach(cat => {
        if (!renderOrder.includes(cat)) renderOrder.push(cat);
    });

    renderOrder.forEach(key => {
        const restaurantsInCategory = groupedByCategory[key];
        if (!restaurantsInCategory || restaurantsInCategory.length === 0) return;

        const categoryEl = document.createElement('div');
        categoryEl.className = 'result-category';
        categoryEl.innerHTML = `<h3>${key}</h3>`;
        const restaurantGrid = document.createElement('div');
        restaurantGrid.className = 'restaurant-grid';
        restaurantsInCategory.forEach((resto, index) => {
            const isNumbered = key === 'Trending Spots' || key === 'Local Favorites';
            const card = createRestaurantCard(
                resto,
                searchParams.city,
                isNumbered ? index + 1 : null
            );
            restaurantGrid.appendChild(card);
        });
        categoryEl.appendChild(restaurantGrid);
        elements.guideContent.appendChild(categoryEl);
    });

    // Render Best Of section at the end if it exists
    if (bestOfRestaurants.length > 0) {
        const bestOfSection = document.createElement('div');
        bestOfSection.className = 'result-category';
        const titleText = `Best of ${searchParams.city}`;
        bestOfSection.innerHTML = `<h3>${titleText}</h3>`;
        const carouselContainer = document.createElement('div');
        carouselContainer.className = 'best-of-carousel';
        bestOfRestaurants.forEach(resto => {
            const card = createRestaurantCard(resto, searchParams.city);
            carouselContainer.appendChild(card);
        });
        bestOfSection.appendChild(carouselContainer);
        elements.guideContent.appendChild(bestOfSection);
    }
}

function getBestOfIcon(title = '') {
    const lowerTitle = title.toLowerCase();

    /* eslint-disable max-len -- Inline SVG markup requires long attribute strings */
    const icons = {
        pizza: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><path d="M12 2C8.43 2 5.23 4.43 4.29 7.51L12 19.34l7.71-11.83C18.77 4.43 15.57 2 12 2zm-1.14 14.86L6.5 10H10v6.86zm2.28 0V10h3.5l-4.36 6.86z"/></svg>`,
        burger: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><path d="M18 15h-2v2h2v-2zm0-4h-2v2h2v-2zm0-4h-2v2h2V7zm-6 8h-2v2h2v-2zm0-4h-2v2h2v-2zm0-4h-2v2h2V7zm-4 8H6v2h2v-2zm0-4H6v2h2v-2zm0-4H6v2V7zM4 20h16v-2c0-1.1-.9-2-2-2H6c-1.1 0-2 .9-2 2v2zm0-14v2c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H6c-1.1 0-2 .9-2 2z"/></svg>`,
        sushi: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><path d="M22 11c0-1.66-1.34-3-3-3h-2V6c0-1.1-.9-2-2-2H7C5.9 4 5 4.9 5 6v2H3c-1.66 0-3 1.34-3 3v2c0 1.66 1.34 3 3 3h2v2c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2v-2h2c1.66 0 3-1.34 3-3v-2zm-4-1.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5-1.5-.67-1.5-1.5.67-1.5 1.5-1.5zM6 9.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5S4.5 11.83 4.5 11 5.17 9.5 6 9.5z"/></svg>`,
        breakfast: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><path d="M18.5 3H6c-1.1 0-2 .9-2 2v5.71c0 3.83 2.95 7.18 6.78 7.29 3.96.12 7.22-3.06 7.22-7v-1h.5c1.93 0 3.5-1.57 3.5-3.5S20.43 3 18.5 3zM16 13c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zM4 19h16v2H4v-2z"/></svg>`,
        coffee: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><path d="M20 3H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.11 0 2-.89 2-2V5c0-1.11-.89-2-2-2zm0 5h-2V5h2v3zM4 19h16v2H4v-2z"/></svg>`,
        default: `<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 0 24 24" width="24"><path d="M0 0h24v24H0z" fill="none"/><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>`,
    };
    /* eslint-enable max-len */

    if (lowerTitle.includes('pizza')) return icons.pizza;
    if (lowerTitle.includes('burger')) return icons.burger;
    if (lowerTitle.includes('sushi')) return icons.sushi;
    if (lowerTitle.includes('breakfast')) return icons.breakfast;
    if (lowerTitle.includes('coffee')) return icons.coffee;
    return icons.default;
}

function getBestOfColor(title = '') {
    const lowerTitle = title.toLowerCase();
    if (lowerTitle.includes('burger')) return 'red';
    if (lowerTitle.includes('sushi')) return 'black';
    if (lowerTitle.includes('pizza')) return 'orange';
    if (lowerTitle.includes('breakfast')) return 'orange';
    if (lowerTitle.includes('coffee')) return 'coffee';
    return 'default'; // A fallback color like blue
}

// Utility function to shorten text to max 3 sentences
function shortenToSentences(text, maxSentences = 3) {
    if (!text) return '';
    
    // Split by sentence endings (., !, ?)
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    
    // Take only the first maxSentences
    const shortened = sentences.slice(0, maxSentences).join(' ');
    
    return shortened.trim();
}

function createRestaurantCard(resto, city, number = null) {
    const card = document.createElement('div');
    const isBestOfCard = resto.is_best_of;

    card.className = 'restaurant-card';
    // opt-in variation class so we can scope styles without breaking existing cards
    card.classList.add('card-variation-2');

    let bestOfHeaderHtml = '';
    if (isBestOfCard) {
        const bestOfColor = getBestOfColor(resto.best_of_title);
        card.classList.add('best-of-card', `color-${bestOfColor}`);

        const iconSvg = getBestOfIcon(resto.best_of_title);
        bestOfHeaderHtml = `
            <div class="best-of-header">
                <div class="best-of-icon">${iconSvg}</div>
                <h5 class="best-of-title">${resto.best_of_title}</h5>
            </div>
        `;
    } else {
        // Assign color based on category so section color schemes are consistent:
        // Trending Spots -> blue (1), Local Favorites -> green (3), Fine Dining -> red (2)
        let colorClassNum = 1; // default blue
        if (resto.category === 'Trending Spots') {
            colorClassNum = 1; // blue
        } else if (resto.category === 'Local Favorites') {
            colorClassNum = 3; // green
        } else if (resto.category === 'Fine Dining') {
            colorClassNum = 2; // red
        }
        card.classList.add(`category-color-${colorClassNum}`);
    }

    // Render a small badge inside the header for numbered lists; we'll inject badgeHtml into the header below
    const badgeHtml = number ? `<div class="badge">${String(number)}</div>` : '';
    if (number) card.classList.add('has-number');

    const mapQuery = encodeURIComponent(`${resto.name}, ${resto.address}, ${city || ''}`);
    const mapUrl = `https://www.google.com/maps?q=${mapQuery}`;
    
    // Simple one-word tags from the data we have
    const tags = [
        resto.price_range,
        resto.cuisine,
        resto.atmosphere,
        resto.category
    ].filter(Boolean).map(tag => tag.split(' ')[0].split(',')[0]);
    
    const tagsHtml = tags.slice(0, 4).map(tag => `<span class="tag-pill">${tag}</span>`).join('');
    // meta HTML (variation uses .meta-tag in the header)
    const metaHtml = tags.slice(0, 4).map(tag => `<span class="meta-tag">${tag}</span>`).join('');
    
    // Shorten stories to 2 sentences max
    const story = shortenToSentences(resto.food_story, 2);
    const experience = shortenToSentences(resto.special_experience, 2);
    
    // Get dishes (API provides minimum 3)
    const dishes = resto.recommended_dishes || [];
    const dishesHtml = dishes.map(dish => `<li>${dish}</li>`).join('');

    const contentEl = document.createElement('div');
    contentEl.className = 'card-content';

    /* eslint-disable max-len -- Complex HTML templates include inline SVG markup */
    contentEl.innerHTML = `
    ${bestOfHeaderHtml}
    <div class="card-header">
        ${badgeHtml}
        <h2 class="restaurant-name">${resto.name}</h2>
        <div class="restaurant-meta">${metaHtml}</div>
    </div>
    <div class="card-content-inner">
        ${story ? `<div class="section story"><h3 class="section-title"><span class="icon icon-yellow"></span> THE STORY</h3><p class="section-text">${story}</p></div>` : ''}
        ${experience ? `<div class="section experience"><h3 class="section-title"><span class="icon icon-orange"></span> SPECIAL EXPERIENCE</h3><p class="section-text">${experience}</p></div>` : ''}
        ${dishesHtml ? `<div class="section dishes"><h3 class="section-title"><span class="icon icon-green"></span> RECOMMENDED DISHES</h3><ul class="dishes-list">${dishesHtml}</ul></div>` : ''}
        <a href="${mapUrl}" target="_blank" rel="noopener noreferrer" class="view-map-button">View on Map</a>
    </div>
    `;
    /* eslint-enable max-len */
    card.appendChild(contentEl);
    return card;
}

// Progressive Loading UI
export function showProgressiveLoader() {
    const stages = [
        { id: 'analyze', icon: '🔍', title: 'Analyzing your preferences', description: 'Understanding what you\'re looking for...' },
        { id: 'search', icon: '🌐', title: 'Searching the web', description: 'Scanning thousands of sources for the best spots...' },
        { id: 'evaluate', icon: '⚖️', title: 'Evaluating restaurants', description: 'Comparing reviews, ratings, and recommendations...' },
        { id: 'curate', icon: '✨', title: 'Curating your guide', description: 'Selecting the perfect matches just for you...' }
    ];

    const loaderHTML = `
        <div class="progressive-loader">
            <div class="loader-animation">
                <div class="loader-circle"></div>
            </div>
            <h3 class="loader-main-message">Creating your perfect guide</h3>
            <p class="loader-sub-message">This usually takes 15-20 seconds</p>
            <div class="loader-stages">
                ${stages.map(stage => `
                    <div class="loader-stage" data-stage="${stage.id}">
                        <div class="loader-stage-icon">${stage.icon}</div>
                        <div class="loader-stage-content">
                            <h4 class="loader-stage-title">${stage.title}</h4>
                            <p class="loader-stage-description">${stage.description}</p>
                        </div>
                        <div class="loader-stage-status"></div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;

    elements.guideContent.innerHTML = loaderHTML;
    
    // Start progressive animation
    animateLoaderStages();
}

function animateLoaderStages() {
    const stages = document.querySelectorAll('.loader-stage');
    const stageDuration = 4000; // 4 seconds per stage
    
    stages.forEach((stage, index) => {
        // Activate stage
        setTimeout(() => {
            stage.classList.add('active');
        }, index * stageDuration);
        
        // Complete stage (except the last one, which completes when data arrives)
        if (index < stages.length - 1) {
            setTimeout(() => {
                stage.classList.remove('active');
                stage.classList.add('completed');
                stage.querySelector('.loader-stage-status').textContent = '✓';
            }, (index + 1) * stageDuration);
        }
    });
}

export function completeProgressiveLoader() {
    const lastStage = document.querySelector('.loader-stage:last-child');
    if (lastStage && lastStage.classList.contains('active')) {
        lastStage.classList.remove('active');
        lastStage.classList.add('completed');
        lastStage.querySelector('.loader-stage-status').textContent = '✓';
    }
}

export function renderLibrary(guides, currentUser) {
    if (!elements.libraryContent) return;
    elements.libraryContent.innerHTML = '';
    if (!currentUser) {
        setEmptyMessage(elements.libraryContent, 'Please log in to view your saved guides.');
        return;
    }
    if (guides.length === 0) {
        setEmptyMessage(elements.libraryContent, 'You haven\'t saved any guides yet.');
        return;
    }
    renderGuideCards(elements.libraryContent, guides, true); // true for showing delete button
}

export function renderAllGuides(guides) {
    if (!elements.exploreContent) {
        logger.warn('exploreContent element not found');
        return;
    }
    
    logger.info('Rendering all guides', { count: guides.length });
    elements.exploreContent.innerHTML = '';
    if (guides.length === 0) {
        elements.exploreContent.innerHTML = `
            <div class="guides-empty">
                <div class="guides-empty-icon">🗺️</div>
                <h4>No guides yet</h4>
                <p>Be the first to create a guide!</p>
            </div>
        `;
        return;
    }
    renderGuideCards(elements.exploreContent, guides, false); // false for not showing delete button
}

export function renderMyGuides(guides, currentUser = null) {
    if (!elements.myGuidesContent) {
        logger.warn('myGuidesContent element not found');
        return;
    }
    
    elements.myGuidesContent.innerHTML = '';
    if (guides.length === 0) {
        const message = currentUser 
            ? "You haven't created any guides yet. Head to Search to create your first guide!"
            : "Login to create and save your own guides.";
        elements.myGuidesContent.innerHTML = `
            <div class="guides-empty">
                <div class="guides-empty-icon">✨</div>
                <h4>No guides yet</h4>
                <p>${message}</p>
            </div>
        `;
        return;
    }
    renderGuideCards(elements.myGuidesContent, guides, true); // true for showing delete button
    if (typeof addCardEventListeners === 'function') {
        addCardEventListeners();
    }
}

export function renderGuideCards(container, guides, showDelete) {
    container.innerHTML = '';
    guides.forEach((guide) => {
        if (!guide) return;
        const card = document.createElement('div');
        card.className = 'guide-card';
        
        const city = guide.params?.city || guide.city || 'City';
        const guideName = guide.params?.dish
            ? `Top 10 ${guide.params.dish}`
            : `Your Custom Guide`;
        const likeCount = guide.likeCount || 0;
        const commentCount = guide.commentCount || 0;
        const placeCount = guide.data?.length || 0;

        // Use saved cityImage if available, otherwise fallback to Unsplash
        const cityImage = guide.cityImage || `https://source.unsplash.com/400x200/?${encodeURIComponent(city)},cityscape`;
        
        /* eslint-disable max-len -- Guide card template includes inline elements */
        card.innerHTML = `
            <div class="guide-card-image">
                <img src="${cityImage}" alt="${city}" loading="lazy">
                <div class="guide-card-city-badge">${city}</div>
            </div>
            <div class="guide-card-body">
                <h3 class="guide-card-title">${guideName}</h3>
                <div class="guide-card-stats">
                    <div class="stat-item">
                        <span>❤️</span>
                        <span>${likeCount}</span>
                    </div>
                    <div class="stat-item">
                        <span>💬</span>
                        <span>${commentCount}</span>
                    </div>
                    <div class="stat-item">
                        <span>📌</span>
                        <span>${placeCount} places</span>
                    </div>
                </div>
                <div class="guide-card-actions">
                    <button class="guide-card-btn guide-card-btn-primary view-guide-btn" data-id="${guide.id}">View Guide</button>
                    <button class="guide-card-btn guide-card-btn-secondary share-guide-btn" data-id="${guide.id}">Share</button>
                </div>
            </div>
        `;
        /* eslint-enable max-len */
        container.appendChild(card);
    });
}

// Add event listeners for share buttons on guide cards
export function addCardEventListeners() {
    // View Guide buttons (already handled elsewhere if needed)
    // Share Guide buttons
    document.querySelectorAll('.share-guide-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const guideId = btn.getAttribute('data-id');
            const shareUrl = `${window.location.origin}/#guide=${guideId}`;
            if (navigator.share) {
                navigator.share({
                    title: 'Check out this guide!',
                    url: shareUrl
                });
            } else {
                navigator.clipboard.writeText(shareUrl);
                showToast('Guide link copied to clipboard!', 'info');
            }
        });
    });
}

export function updateAuthUI(user, loginHandler, logoutHandler) {
    /* eslint-disable max-len -- Auth UI templates contain inline attributes */
    const desktopHtml = user ? `
        <div class="user-profile">
            <img src="${user.photoURL || ''}" alt="User avatar" class="user-avatar">
            <span class="user-name">${user.displayName || 'User'}</span>
            <button id="logout-button-desktop" class="button-secondary">Logout</button>
        </div>
    ` : `<button id="login-button-desktop" class="button-primary">Login</button>`;

    const mobileHtml = user ? `
        <div class="user-profile">
            <img src="${user.photoURL || ''}" alt="User avatar" class="user-avatar">
            <span class="user-name">${user.displayName || 'User'}</span>
            <button id="logout-button-mobile" class="button-secondary">Logout</button>
        </div>
    ` : `<button id="login-button-mobile" class="button-primary">Login</button>`;

    elements.authContainer.innerHTML = desktopHtml;
    elements.mobileAuthContainer.innerHTML = mobileHtml;
    /* eslint-enable max-len */

    if (user) {
        document.getElementById('logout-button-desktop').addEventListener('click', logoutHandler);
        document.getElementById('logout-button-mobile').addEventListener('click', logoutHandler);
    } else {
        document.getElementById('login-button-desktop').addEventListener('click', loginHandler);
        document.getElementById('login-button-mobile').addEventListener('click', loginHandler);
    }
}

export function updateLikeButtonUI(likeCount, isLiked, currentUser, guideId) {
    if (!guideId) {
        elements.likeButton.disabled = true;
        elements.likeButton.classList.remove('liked');
        elements.likeCountEl.textContent = '0';
        return;
    }

    elements.likeButton.disabled = !currentUser;
    elements.likeCountEl.textContent = String(likeCount);
    if (isLiked) {
        elements.likeButton.classList.add('liked');
        elements.likeButton.setAttribute('aria-label', 'Unlike Guide');
    } else {
        elements.likeButton.classList.remove('liked');
        elements.likeButton.setAttribute('aria-label', 'Like Guide');
    }
}

export function updateCommentFormUI(user) {
    if (user) {
        elements.commentInput.disabled = false;
        elements.commentSubmitBtn.disabled = false;
        elements.commentLoginPrompt.hidden = true;
        elements.commentUserAvatar.src = user.photoURL;
        elements.commentUserAvatar.hidden = false;
        elements.commentInput.placeholder = 'Add a comment...';
    } else {
        elements.commentInput.disabled = true;
        elements.commentSubmitBtn.disabled = true;
        elements.commentLoginPrompt.hidden = false;
        elements.commentUserAvatar.hidden = true;
        elements.commentInput.placeholder = 'Log in to leave a comment';
    }
}

export function renderComments(comments) {
    elements.commentsList.innerHTML = '';
    if (comments.length === 0) {
        setEmptyMessage(
            elements.commentsList,
            'No comments yet. Be the first to share your thoughts!'
        );
        return;
    }

    comments.forEach(comment => {
        const commentEl = document.createElement('div');
        commentEl.className = 'comment-item';

        let timeAgo = 'Just now';
        if (comment.createdAt) {
            if (comment.createdAt instanceof Date) {
                timeAgo = comment.createdAt.toLocaleString();
            } else if (typeof comment.createdAt.toDate === 'function') {
                timeAgo = comment.createdAt.toDate().toLocaleString();
            }
        }

        const avatarSrc = comment.userAvatar || 'https://www.gravatar.com/avatar/?d=mp';
        const userName = comment.userName || 'Anonymous';
        const text = comment.text || '';

        commentEl.innerHTML = `
            <img src="${avatarSrc}" alt="${userName}'s avatar" class="user-avatar">
            <div class="comment-content">
                <div class="comment-header">
                    <span class="comment-user-name">${userName}</span>
                    <span class="comment-timestamp">${timeAgo}</span>
                </div>
                <p class="comment-text">${text}</p>
            </div>
        `;
        elements.commentsList.appendChild(commentEl);
    });
}

export function showToast(message, type = '') {
    try {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast ${type}`.trim();
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.transition = 'opacity 300ms ease';
            toast.style.opacity = '0';
            setTimeout(() => {
                if (container.contains(toast)) {
                    container.removeChild(toast);
                }
            }, 350);
        }, 2500);
    } catch (e) {
        logger.warn('showToast failed', e);
    }
}

// Render subscription plans
export function renderSubscriptionPlans(plans, currentPlan = 'free', onSelectPlan) {
    if (!elements.subscriptionPackages) {
        logger.warn('subscriptionPackages element not found');
        return;
    }

    elements.subscriptionPackages.innerHTML = '';

    Object.values(plans).forEach(plan => {
        const isCurrentPlan = plan.id === currentPlan;
        const card = document.createElement('div');
        card.className = `subscription-card ${plan.popular ? 'popular' : ''} ${isCurrentPlan ? 'current' : ''}`;

        const featuresHtml = plan.features.map(feature => `<li>✓ ${feature}</li>`).join('');
        
        /* eslint-disable max-len */
        card.innerHTML = `
            ${plan.popular ? '<div class="popular-badge">Most Popular</div>' : ''}
            <div class="plan-header">
                <h3 class="plan-name">${plan.name}</h3>
                <div class="plan-price">${plan.priceText}</div>
                <div class="plan-coins">🪙 ${plan.coins.toLocaleString()} coins/month</div>
            </div>
            <p class="plan-description">${plan.description}</p>
            <ul class="plan-features">
                ${featuresHtml}
            </ul>
            <button 
                class="plan-select-btn ${isCurrentPlan ? 'current-plan-btn' : 'photoroom-cta'}" 
                data-plan-id="${plan.id}"
                ${isCurrentPlan ? 'disabled' : ''}>
                ${isCurrentPlan ? 'Current Plan' : plan.price === 0 ? 'Select Free Plan' : `Subscribe for ${plan.priceText}`}
            </button>
        `;
        /* eslint-enable max-len */

        const button = card.querySelector('.plan-select-btn');
        if (!isCurrentPlan) {
            button.addEventListener('click', () => onSelectPlan(plan));
        }

        elements.subscriptionPackages.appendChild(card);
    });
}
