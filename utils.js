/* eslint-disable no-console */
// Error handling and logging utilities for production

class Logger {
    constructor() {
        this.isDevelopment = import.meta.env.MODE === 'development';
        this.enableDebugMode = import.meta.env.VITE_ENABLE_DEBUG_MODE === 'true';
    }

    info(message, data = null) {
        if (this.isDevelopment || this.enableDebugMode) {
            console.info(`[INFO] ${message}`, data || '');
        }
    }

    warn(message, data = null) {
        console.warn(`[WARN] ${message}`, data || '');
        // In production, you might want to send this to a logging service
        this.sendToLoggingService('warn', message, data);
    }

    error(message, error = null) {
        console.error(`[ERROR] ${message}`, error || '');
        // In production, send critical errors to monitoring service
        this.sendToLoggingService('error', message, error);
    }

    debug(message, data = null) {
        if (this.isDevelopment && this.enableDebugMode) {
            console.debug(`[DEBUG] ${message}`, data || '');
        }
    }

    sendToLoggingService(level, message, data) {
        // In a real production app, you'd send this to services like:
        // - Google Cloud Logging
        // - Sentry
        // - LogRocket
        // - DataDog
        if (!this.isDevelopment && typeof window !== 'undefined') {
            // Example: Send to analytics or error reporting service
            try {
                // This is where you'd integrate with your monitoring service
                // For now, we'll just store in local storage for demo purposes
                const errorLog = {
                    timestamp: new Date().toISOString(),
                    level,
                    message,
                    data,
                    userAgent: navigator.userAgent,
                    url: window.location.href
                };

                const existingLogs = JSON.parse(localStorage.getItem('errorLogs') || '[]');
                existingLogs.push(errorLog);

                // Keep only last 50 error logs to avoid storage bloat
                const recentLogs = existingLogs.slice(-50);
                localStorage.setItem('errorLogs', JSON.stringify(recentLogs));
            } catch (e) {
                // Fail silently to avoid infinite error loops
            }
        }
    }
}

export const logger = new Logger();

// Error boundary utility for handling uncaught errors
export class ErrorHandler {
    static init() {
        // Global error handler for uncaught JavaScript errors
        window.addEventListener('error', (event) => {
            logger.error('Uncaught JavaScript error', {
                message: event.message,
                filename: event.filename,
                lineno: event.lineno,
                colno: event.colno,
                stack: event.error?.stack
            });
        });

        // Global handler for unhandled promise rejections
        window.addEventListener('unhandledrejection', (event) => {
            logger.error('Unhandled promise rejection', {
                reason: event.reason,
                stack: event.reason?.stack
            });
        });
    }

    static handleAsyncError(asyncFunction, fallbackMessage = 'An error occurred') {
        return async (...args) => {
            try {
                return await asyncFunction(...args);
            } catch (error) {
                logger.error(fallbackMessage, error);
                throw error;
            }
        };
    }
}

// Input validation utilities
export class InputValidator {
    static sanitizeString(input) {
        if (typeof input !== 'string') return '';
        return input.trim().replace(/[<>]/g, '');
    }

    static validateCity(city) {
        const sanitized = this.sanitizeString(city);
        if (!sanitized || sanitized.length < 2 || sanitized.length > 100) {
            throw new Error('City name must be between 2 and 100 characters');
        }
        return sanitized;
    }

    static validateDish(dish) {
        if (!dish) return '';
        const sanitized = this.sanitizeString(dish);
        if (sanitized.length > 100) {
            throw new Error('Dish name must be less than 100 characters');
        }
        return sanitized;
    }

    static validateSearchParams(params) {
        return {
            city: this.validateCity(params.city),
            dish: this.validateDish(params.dish),
            price: params.price || '',
            audience: params.audience || '',
            vibes: Array.isArray(params.vibes) ? params.vibes.slice(0, 10) : [],
            diets: Array.isArray(params.diets) ? params.diets.slice(0, 5) : []
        };
    }
}

// Rate limiting utility
export class RateLimit {
    constructor(maxRequests = 5, windowMs = 60000) { // 5 requests per minute by default
        this.maxRequests = maxRequests;
        this.windowMs = windowMs;
        this.requests = new Map();
    }

    canMakeRequest(userId = 'anonymous') {
        const now = Date.now();
        const userRequests = this.requests.get(userId) || [];

        // Clean old requests outside the window
        const validRequests = userRequests.filter(timestamp => now - timestamp < this.windowMs);

        if (validRequests.length >= this.maxRequests) {
            logger.warn('Rate limit exceeded', { userId, requestCount: validRequests.length });
            return false;
        }

        validRequests.push(now);
        this.requests.set(userId, validRequests);
        return true;
    }

    reset(userId = 'anonymous') {
        this.requests.delete(userId);
    }
}

// Performance monitoring utility
export class PerformanceMonitor {
    static measure(name, fn) {
        return async (...args) => {
            const start = performance.now();
            try {
                const result = await fn(...args);
                const end = performance.now();
                logger.debug(`Performance: ${name} took ${end - start}ms`);
                return result;
            } catch (error) {
                const end = performance.now();
                logger.error(`Performance: ${name} failed after ${end - start}ms`, error);
                throw error;
            }
        };
    }
}

export default {
    logger,
    ErrorHandler,
    InputValidator,
    RateLimit,
    PerformanceMonitor
};
