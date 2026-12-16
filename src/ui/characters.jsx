// The characters: Latte (Claude), Mocha (Codex), Matcha (Gemini) and Espresso (the app).
// The pictures are in assets/characters, one per character and mood.
import { themePicture, useTheme } from './theme.js';

const FILE = { claude: 'latte', codex: 'mocha', agy: 'matcha', app: 'espresso' };

// mood: idle, working or waiting. A theme can have its own picture for any of them.
export function Character({ who, mood = 'idle', className = '' }) {
  useTheme();
  const own = themePicture(`${who}-${mood}`) ?? themePicture(`${who}-idle`);
  return <img className={`character ${mood} ${className}`} src={own ?? `../../assets/characters/${FILE[who]}-${mood}.png`} alt="" />;
}
