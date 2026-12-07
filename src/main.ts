import './styles/main.css';
import { Game } from './engine/Game';

const canvas = document.getElementById('viewport') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root');

if (!canvas || !hudRoot) {
  throw new Error('Required DOM containers (#viewport, #hud-root) not found.');
}

new Game(canvas, hudRoot);
