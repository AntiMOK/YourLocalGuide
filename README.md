# Travel Guide App - Production Ready

An AI-powered restaurant discovery application built with Firebase, Vite, and Google Gemini AI.

## ⚠️ IMPORTANT: Deploy Firestore Indexes

Before using the app, you must deploy the Firestore indexes:

```bash
firebase deploy --only firestore:indexes
```

This creates the required composite indexes for:
- Querying guides by `cacheKey` and `createdAt`
- Querying guides by `creatorId` and `createdAt` (for My Guides page)

**If you see an index error in the console**, click the provided link to create it automatically in Firebase Console.

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- Firebase CLI
- Google Cloud Project with Gemini AI API enabled

### Installation

1. **Clone and install dependencies**
   ```bash
   npm install
   cd functions && npm install && cd ..
   ```

2. **Environment Setup**
   ```bash
   # Copy environment template
   cp .env.example .env.local
   
   # Edit .env.local with your actual Firebase config
   # NEVER commit .env.local to version control
   ```

3. **Firebase Configuration**
   ```bash
   # Login to Firebase
   firebase login
   
   # Initialize project (if not already done)
   firebase init
   
   # Set Gemini API key for Cloud Functions
   firebase functions:config:set gemini.key="your_gemini_api_key_here"
   ```

4. **Development**
   ```bash
   # Start emulators
   npm run serve
   
   # In another terminal, start Vite dev server
   npm run dev
   ```

## 🔒 Security Features Implemented

### ✅ Environment Security
- API keys moved to environment variables
- Sensitive data excluded from version control
- Production vs development environment separation

### ✅ Input Validation & Sanitization
- Server-side input validation in Cloud Functions
- Client-side input sanitization
- SQL injection and XSS protection

### ✅ Rate Limiting
- API rate limiting (10 requests/minute per user)
- Client-side rate limiting for search requests
- Prevents abuse and DoS attacks

### ✅ Security Headers
- Content Security Policy headers
- XSS Protection
- Clickjacking protection
- HTTPS enforcement

### ✅ Error Handling & Logging
- Comprehensive error handling
- Production-ready logging system
- Error monitoring and reporting

### ✅ Code Quality
- ESLint configuration for code quality
- Security-focused linting rules
- Consistent code formatting

## 🏗️ Production Deployment

### Pre-deployment Checklist

1. **Security Audit**
   ```bash
   npm run security:audit
   npm run lint:check
   ```

2. **Environment Variables**
   - Set all required environment variables in Firebase hosting
   - Ensure `.env.production` is configured
   - Verify Gemini API key is set in Firebase Functions config

3. **Build and Deploy**
   ```bash
   # Production build
   npm run build
   
   # Deploy to Firebase
   npm run deploy
   ```

### Environment Variables

#### Required for Production
```bash
# Firebase Configuration
VITE_FIREBASE_API_KEY=your_production_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
VITE_FIREBASE_MEASUREMENT_ID=your_measurement_id
VITE_FIREBASE_DATABASE_ID=your_database_id_or_(default)

# Feature Flags
VITE_ENABLE_ANALYTICS=true
VITE_ENABLE_DEBUG_MODE=false
```

#### Cloud Functions Environment
```bash
# Set in Firebase Functions config
firebase functions:config:set gemini.key="your_gemini_api_key"
```

## 🔧 Configuration

### Firebase Security Rules

Ensure your Firestore rules are properly configured:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Guides: readable by all, writable by authenticated users
    match /guides/{guideId} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    
    // User data: only accessible by the user themselves
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    
    // Comments: readable by all, writable by authenticated users
    match /comments/{commentId} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    
    // Likes: only accessible by authenticated users
    match /likes/{likeId} {
      allow read, write: if request.auth != null;
    }
  }
}
```

### Content Security Policy

The app includes security headers. For additional security, consider adding a CSP meta tag to `index.html`:

```html
<meta http-equiv="Content-Security-Policy" content="
  default-src 'self';
  script-src 'self' 'unsafe-inline' https://apis.google.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  font-src 'self' https://fonts.gstatic.com;
  img-src 'self' data: https: blob:;
  connect-src 'self' https://*.firebaseapp.com https://*.googleapis.com;
">
```

## 📊 Monitoring & Analytics

### Error Monitoring
The app includes comprehensive error logging. In production, integrate with:
- Google Cloud Logging
- Sentry for error tracking
- Firebase Crashlytics
- Custom analytics dashboards

### Performance Monitoring
- Firebase Performance Monitoring enabled
- Core Web Vitals tracking
- API response time monitoring

## 🚨 Security Considerations

### API Key Security
- ✅ Firebase API keys are domain-restricted in Firebase Console
- ✅ Gemini API key is securely stored in Firebase Functions config
- ✅ No sensitive keys exposed in client-side code

### Data Protection
- ✅ User data is properly segmented and protected
- ✅ Input validation on all user inputs
- ✅ Rate limiting prevents abuse
- ✅ HTTPS enforced for all connections

### Authentication Security
- ✅ Google OAuth integration
- ✅ Firebase Auth security rules
- ✅ Proper session management

## 🔄 CI/CD Pipeline (Recommended)

For production deployments, set up automated CI/CD:

```yaml
# .github/workflows/deploy.yml
name: Deploy to Firebase
on:
  push:
    branches: [main]
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v2
      - uses: actions/setup-node@v2
        with:
          node-version: '18'
      - run: npm ci
      - run: npm run lint:check
      - run: npm run security:audit
      - run: npm run build
      - uses: FirebaseExtended/action-hosting-deploy@v0
        with:
          repoToken: '${{ secrets.GITHUB_TOKEN }}'
          firebaseServiceAccount: '${{ secrets.FIREBASE_SERVICE_ACCOUNT }}'
          projectId: your-project-id
```

## 📝 License

This project is private and proprietary. Unauthorized distribution is prohibited.

## 🆘 Support

For production issues:
1. Check Firebase Console for errors
2. Review Cloud Function logs
3. Monitor application performance metrics
4. Check security audit reports

---

**⚠️ Important**: Before going live, ensure all security measures are properly configured and tested.
---

## 🪟 Windows Deployment Guide

### Build and Deploy (Windows)

1) **Install nvm-windows and switch to Node 18:**
   - Download from https://github.com/coreybutler/nvm-windows/releases
   - Install and then in an Administrator PowerShell:

```powershell
nvm install 18
nvm use 18
node -v  # Should show v18.x.x
npm -v   # Should show npm version
```

2) **Install dependencies and build:**

```powershell
cd "C:\Users\user\Desktop\guide-app"
rd /s /q node_modules  # Clean install
npm install
cd functions
npm install
cd ..
npm run build
```

3) **Deploy to Firebase:**

```powershell
firebase deploy
```

**Notes:**
- This project uses Vite; build output goes to `dist/` which Firebase Hosting is configured to serve
- If you keep an inline Firebase initialization in `index.html`, ensure it doesn't conflict with `firebase.js`

### Release Checklist and Gemini Setup

1) **Prerequisites**
   - Node.js 18 (see steps above with nvm-windows)
   - Firebase CLI installed and logged in

```powershell
npm i -g firebase-tools
firebase login
firebase --version
```

2) **Configure the Gemini API key for Cloud Functions (production/staging)**
   - Set the key in Firebase Functions config (kept server-side and secure):

```powershell
firebase functions:config:set gemini.key="YOUR_GEMINI_API_KEY"
firebase functions:config:get
```

You should see something like:
```json
{ "gemini": { "key": "YOUR_GEMINI_API_KEY" } }
```

3) **Local development options**

Run emulators:
```powershell
npm run serve
```

Optional: use a local environment variable for the Gemini key when running the emulator:
```powershell
$env:GEMINI_API_KEY = "YOUR_GEMINI_API_KEY"
npm run serve
```

Optional: deterministic mock responses without calling the model:
```powershell
$env:FAKE_AI = "true"
npm run serve
```

4) **Frontend dev server**

```powershell
npm run dev
# open http://localhost:5173/
```

5) **Build and deploy**

```powershell
npm run build
firebase deploy
```

6) **Smoke test (manual)**
   - Home → Search → Create Guide → Guide renders
   - Click "Find More" → items append (no duplicates)
   - Click Share → link copied with `#guide=<id>`; opening the link loads that guide again
   - Sign in → Like/Comment work; refresh confirms persistence

### Troubleshooting

- **"The Gemini API key is not configured" on function calls:**
   - Ensure you ran `firebase functions:config:set gemini.key="..."` and redeployed functions
   - For local, set `$env:GEMINI_API_KEY` or `$env:FAKE_AI = "true"` before `npm run serve`

- **Infinite Firestore connection attempts on localhost:**
   - `firebase.js` auto-disables Firestore network if emulators aren't reachable; verify the emulator terminal for errors and restart with `npm run serve`

- **Client attempts to import @google/genai:**
   - The client no longer includes @google/genai; if you re-add it, keys will be exposed. Keep all model calls server-side in `functions/` only.

**⚠️ Important**: Before going live, ensure all security measures are properly configured and tested.
