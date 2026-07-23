// MiTienda API server entrypoint.
import express from 'express';
import cors from 'cors';
import { seed } from './db.js';
import storeRoutes from './routes/store.js';
import adminRoutes from './routes/admin.js';

seed(); // create schema + demo data on first boot (idempotent)

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/', (req, res) => res.json({ name: 'MiTienda API', status: 'ok' }));
app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api', storeRoutes);       // public storefront
app.use('/api/admin', adminRoutes); // merchant admin

// 404 + error fallbacks
app.use((req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

const PORT = process.env.PORT || 4100;
app.listen(PORT, () => console.log(`MiTienda API on http://localhost:${PORT}`));
