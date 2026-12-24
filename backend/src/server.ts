import app from "./app.js";
import { env } from "./config/env.js";

app.listen(env.PORT, () => {
    console.log(
        `RentLoop backend running on port ${env.PORT}`
    );
});