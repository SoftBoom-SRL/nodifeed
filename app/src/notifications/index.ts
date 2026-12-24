import type { Permission } from './types';

// Sul web l'app serve solo per provare le schermate: niente notifiche.
export function startNotifications() {}
export const getPermission = async (): Promise<Permission> => 'unavailable';
export const askPermission = getPermission;
export const openSettings = async () => {};
export const registerDevice = async () => {};
export const setBadge = (_n: number) => {};
export const sendDemoNotification = async () => false;
