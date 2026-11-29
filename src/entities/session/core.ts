/**
 * Platform-free public API of this slice: types and business rules, no React or React Native.
 * Pure code and the node tests import from here; UI code imports from ./index, which re-exports it.
 */
export { isSession } from './model/guards';
export { type DispatchContact, type Driver, type Session } from './model/types';
