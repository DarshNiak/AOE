import './style.css';
import { Menu } from './ui/menu';

// touch devices (phones, tablets) get touch controls and the compact layout
const touch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
if (touch) document.body.classList.add('touch');
// iOS Safari ignores user-scalable=no: block its page pinch-zoom ourselves (double-tap zoom is off via CSS touch-action)
document.addEventListener('gesturestart', e => e.preventDefault());

const app = document.getElementById('app')!;
new Menu(app);
