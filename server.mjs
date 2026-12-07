import { createApp } from "./app.mjs";
import { classify } from "./mock-ai.mjs";

const port = Number(process.env.PORT || 3000);

createApp({ classify }).listen(port, "127.0.0.1", () => {
  console.log(`http://127.0.0.1:${port}`);
});
