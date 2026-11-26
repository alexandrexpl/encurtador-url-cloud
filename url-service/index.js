const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const os = require('os');
const client = require('prom-client');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3001;
const ANALYTICS_URL = process.env.ANALYTICS_URL || 'http://analytics-service:3002';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

client.collectDefaultMetrics();
const redirectsCounter = new client.Counter({
  name: 'url_redirects_total',
  help: 'Total de redirecionamentos realizados'
});

function generateCode() {
  return Math.random().toString(36).substring(2, 8);
}

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'url-service',
    instance: os.hostname()
  });
});

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', client.register.contentType);
  res.end(await client.register.metrics());
});

app.get('/urls', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM urls ORDER BY created_at DESC LIMIT 20');
    res.json(result.rows);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', event: 'list_urls_error', error: err.message }));
    res.status(500).json({ error: 'Erro ao listar URLs' });
  }
});

app.post('/shorten', async (req, res) => {
  const { original_url } = req.body;
  if (!original_url) return res.status(400).json({ error: 'original_url e obrigatoria' });

  const short_code = generateCode();
  try {
    const result = await pool.query(
      'INSERT INTO urls (short_code, original_url) VALUES ($1, $2) RETURNING *',
      [short_code, original_url]
    );
    console.log(JSON.stringify({ level: 'info', event: 'url_created', short_code, instance: os.hostname() }));
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', event: 'url_create_error', error: err.message }));
    res.status(500).json({ error: 'Erro ao encurtar URL' });
  }
});

app.get('/:code', async (req, res) => {
  const { code } = req.params;
  try {
    const result = await pool.query('SELECT original_url FROM urls WHERE short_code = $1', [code]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'URL nao encontrada' });

    redirectsCounter.inc();
    console.log(JSON.stringify({ level: 'info', event: 'url_redirect', short_code: code, instance: os.hostname() }));

    fetch(`${ANALYTICS_URL}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ short_code: code, user_agent: req.headers['user-agent'] || 'unknown' })
    }).catch(err => {
      console.error(JSON.stringify({ level: 'warn', event: 'analytics_unreachable', error: err.message }));
    });

    res.redirect(302, result.rows[0].original_url);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', event: 'redirect_error', error: err.message }));
    res.status(500).json({ error: 'Erro no redirecionamento' });
  }
});

app.listen(PORT, () => {
  console.log(JSON.stringify({ level: 'info', event: 'service_started', service: 'url-service', port: PORT }));
});
