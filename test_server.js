const express = require('express');
const app = express();
const PORT = 3078;

app.use(express.json());

app.post('/test', (req, res) => {
    console.log('BODY:', req.body);
    res.json({ received: req.body });
});

app.listen(PORT, () => console.log(`Test server on ${PORT}`));
