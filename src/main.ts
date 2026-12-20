import './styles.css';
import { Game } from './game/Game';

async function bootstrap(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app root element');
  }

  const game = await Game.create(container);
  game.start();
}

bootstrap().catch((err) => {
  console.error('Failed to initialize OVERDRIVE:', err);
});
