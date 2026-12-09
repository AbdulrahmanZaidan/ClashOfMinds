import { fileURLToPath } from 'node:url'

export default {
  plugins: {
    // explicit path so the build works no matter which folder it is started from
    tailwindcss: { config: fileURLToPath(new URL('./tailwind.config.js', import.meta.url)) },
    autoprefixer: {},
  },
}
