// Backwards-compatible import; transport error handling lives in transport/http.
export { errorHandler, notFoundHandler } from '../transport/http/middleware/errors.js';
