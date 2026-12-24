import 'expo-router/entry';

// Questo import definisce l'attività che Android può avviare ad app chiusa, senza schermate, per
// consegnare una risposta. Deve stare qui, non dentro una schermata.
import { startNotifications } from './src/notifications';

startNotifications();
