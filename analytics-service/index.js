const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const os = require('os');
const client = require('prom-client');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3002;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

client.collectDefaultMetrics();
const clicksCounter = new client.Counter({
  name: 'analytics_clicks_recorded_total',
  help: 'Total de cliques registrados no banco'
});

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'analytics-service',
    instance: os.hostname()
  });
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});

app.post('/track', async (req, res) => {
  const { short_code, user_agent } = req.body;
  if (!short_code) return res.status(400).json({ error: 'short_code e obrigatorio' });

  try {
    await pool.query(
      'INSERT INTO clicks (short_code, user_agent) VALUES ($1, $2)',
      [short_code, user_agent || 'unknown']
    );
    clicksCounter.inc();
    console.log(JSON.stringify({ level: 'info', event: 'click_recorded', short_code, instance: os.hostname() }));
    res.status(201).json({ status: 'recorded' });
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', event: 'click_record_error', error: err.message }));
    res.status(500).json({ error: 'Erro ao registrar clique' });
  }
});

app.get('/stats', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT short_code, COUNT(*)::int AS total_clicks, MAX(clicked_at) AS last_click
      FROM clicks
      GROUP BY short_code
      ORDER BY total_clicks DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', event: 'stats_error', error: err.message }));
    res.status(500).json({ error: 'Erro ao buscar estatisticas' });
  }
});

app.listen(PORT, () => {
  console.log(JSON.stringify({ level: 'info', event: 'service_started', service: 'analytics-service', port: PORT }));
});
