import express from 'express';
import seed from '../../../data/materials.json' assert { type: 'json' };

const router = express.Router();

router.get('/api/materials', (_req, res) => res.json({ materials: seed }));
router.get('/api/materials/:id', (req, res) => {
  const id = req.params.id;
  const m = seed.find((x) => x.id === id || x.sku === id);
  if (m) return res.json(m);
  return res.status(404).json({ error: 'not found' });
});

export default router;
