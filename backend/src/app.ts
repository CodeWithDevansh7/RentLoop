import express from "express";

const app = express();

app.use(express.json());

app.get("/health/live", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
        status: "ok"
    });
});

export default app;