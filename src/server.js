
import { createApp } from './app.js';

const PORT = process.env.PORT || 3000;

const app = createApp();

app.listen(PORT, () => {
  console.log(
    `Alcovia Tool Service running on http://localhost:${PORT}`
  );

  console.log(
    `Simulated time: ${app.locals.store.data.meta.now}`
  );
});
