import { CONFIG } from '../config/index.js';
import { getApiUrl } from './env.js';

/**
 * The address API calls go to: EZMODO_API_URL, else the build's own. One
 * function, so what is reported and checked is what is called.
 */
export function apiBaseUrl() {
  return getApiUrl() || CONFIG.apiUrl;
}
