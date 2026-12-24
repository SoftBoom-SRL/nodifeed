import { config, type CardAction } from './config';

type Drag = { translationX: number; translationY: number; velocityX: number; velocityY: number };

/**
 * Cosa vuole dire il gesto appena finito, o null se la carta torna al suo posto.
 *
 * Gira nel thread dell'interfaccia. Sta qui, fuori dal componente, perché React Compiler sposta le
 * funzioni scritte dentro a un worklet e lì non si possono più chiamare: l'app si chiuderebbe.
 */
export function swipeAction(e: Drag, right: CardAction, left: CardAction, up: CardAction): CardAction {
  'worklet';
  const ax = Math.abs(e.translationX);
  const vertical = e.translationY < 0 && -e.translationY > ax;
  const distance = vertical ? -e.translationY : ax;
  const speed = vertical ? -e.velocityY : e.velocityX * Math.sign(e.translationX);
  if (distance <= config.swipeDistance && !(distance > 40 && speed > config.swipeVelocity)) return null;
  if (vertical) return up;
  return e.translationX > 0 ? right : left;
}
