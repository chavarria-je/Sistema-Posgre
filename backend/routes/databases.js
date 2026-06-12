const express = require('express');
const router = express.Router();
const { Client } = require('pg');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

function getClient(db) {
  return new Client({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: db,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
  });
}

router.get('/databases', async (req, res) => {
  const client = getClient('postgres');
  try {
    await client.connect();
    const result = await client.query(
      `SELECT datname FROM pg_database WHERE datistemplate = false`
    );
    await client.end();
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/databases', async (req, res) => {
  const { nombre } = req.body;
  if (!nombre) return res.status(400).json({ error: 'Nombre requerido' });
  const client = getClient('postgres');
  try {
    await client.connect();
    await client.query(`CREATE DATABASE ${nombre}`);
    await client.end();
    res.json({ mensaje: `Base de datos ${nombre} creada` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/databases/:nombre', async (req, res) => {
  const { nombre } = req.params;
  const client = getClient('postgres');
  try {
    await client.connect();
    await client.query(`DROP DATABASE IF EXISTS ${nombre}`);
    await client.end();
    res.json({ mensaje: `Base de datos ${nombre} eliminada` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/tables/:db', async (req, res) => {
  const { db } = req.params;
  const client = getClient(db);
  try {
    await client.connect();
    const result = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    await client.end();
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/tables/:db', async (req, res) => {
  const { db } = req.params;
  const { nombre, columnas } = req.body;
  if (!nombre || !columnas) return res.status(400).json({ error: 'Nombre y columnas requeridos' });
  const client = getClient(db);
  try {
    await client.connect();
    const cols = columnas.map((c) => `${c.nombre} ${c.tipo}`).join(', ');
    await client.query(`CREATE TABLE ${nombre} (id SERIAL PRIMARY KEY, ${cols})`);
    await client.end();
    res.json({ mensaje: `Tabla ${nombre} creada` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/tables/:db/:tabla', async (req, res) => {
  const { db, tabla } = req.params;
  const client = getClient(db);
  try {
    await client.connect();
    await client.query(`DROP TABLE IF EXISTS ${tabla}`);
    await client.end();
    res.json({ mensaje: `Tabla ${tabla} eliminada` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/columns/:db/:tabla', async (req, res) => {
  const { db, tabla } = req.params;
  const client = getClient(db);
  try {
    await client.connect();
    const result = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = $1
      AND table_schema = 'public'
      ORDER BY ordinal_position
    `, [tabla]);
    await client.end();
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/records/:db/:tabla', async (req, res) => {
  const { db, tabla } = req.params;
  const client = getClient(db);
  try {
    await client.connect();
    const result = await client.query(`SELECT * FROM ${tabla} LIMIT 100`);
    await client.end();
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/records/:db/:tabla', async (req, res) => {
  const { db, tabla } = req.params;
  const datos = req.body;
  const client = getClient(db);
  try {
    await client.connect();
    const columnas = Object.keys(datos).join(', ');
    const valores = Object.values(datos);
    const placeholders = valores.map((_, i) => `$${i + 1}`).join(', ');
    await client.query(`INSERT INTO ${tabla} (${columnas}) VALUES (${placeholders})`, valores);
    await client.end();
    res.json({ mensaje: 'Registro insertado' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/records/:db/:tabla/:id', async (req, res) => {
  const { db, tabla, id } = req.params;
  const datos = req.body;
  const client = getClient(db);
  try {
    await client.connect();
    const sets = Object.keys(datos).map((k, i) => `${k} = $${i + 1}`).join(', ');
    const valores = [...Object.values(datos), id];
    await client.query(`UPDATE ${tabla} SET ${sets} WHERE id = $${valores.length}`, valores);
    await client.end();
    res.json({ mensaje: 'Registro actualizado' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/records/:db/:tabla/:id', async (req, res) => {
  const { db, tabla, id } = req.params;
  const client = getClient(db);
  try {
    await client.connect();
    await client.query(`DELETE FROM ${tabla} WHERE id = $1`, [id]);
    await client.end();
    res.json({ mensaje: 'Registro eliminado' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/query', async (req, res) => {
  const { db, query } = req.body;
  if (!db || !query) {
    return res.status(400).json({ error: 'Base de datos y consulta son requeridos' });
  }
  if (!query.trim().toLowerCase().startsWith('select')) {
    return res.status(400).json({ error: 'Solo se permiten consultas SELECT' });
  }
  const client = getClient(db);
  try {
    await client.connect();
    const result = await client.query(query);
    await client.end();
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/backup/:db', (req, res) => {
  const { db } = req.params;
  const filename = `backup_${db}_${Date.now()}.sql`;
  const backupDir = path.join(__dirname, '..', 'backups');
  const filepath = path.join(backupDir, filename);
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir);
  const cmd = `pg_dump -U ${process.env.DB_USER} -d ${db} -f "${filepath}"`;
  exec(cmd, { env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD } }, (err) => {
    if (err) return res.status(500).json({ error: 'Error al generar backup' });
    res.download(filepath, filename);
  });
});

router.get('/backup/:db/:tabla', (req, res) => {
  const { db, tabla } = req.params;
  const filename = `backup_${db}_${tabla}_${Date.now()}.sql`;
  const backupDir = path.join(__dirname, '..', 'backups');
  const filepath = path.join(backupDir, filename);
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir);
  const cmd = `pg_dump -U ${process.env.DB_USER} -d ${db} -t ${tabla} -f "${filepath}"`;
  exec(cmd, { env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD } }, (err) => {
    if (err) return res.status(500).json({ error: 'Error al generar backup de tabla' });
    res.download(filepath, filename);
  });
});
// Listar backups generados
router.get('/backups/lista', (req, res) => {
  const backupDir = path.join(__dirname, '..', 'backups');
  try {
    if (!fs.existsSync(backupDir)) {
      return res.json([]);
    }
    const archivos = fs.readdirSync(backupDir).filter(f => f.endsWith('.sql'));
    const lista = archivos.map(archivo => {
      try {
        const stats = fs.statSync(path.join(backupDir, archivo));
        const kb = stats.size / 1024;
        const size = kb >= 1024
          ? (kb / 1024).toFixed(2) + ' MB'
          : kb.toFixed(2) + ' KB';
        return {
          nombre: archivo,
          fecha: stats.mtime,
          size: size
        };
      } catch {
        return {
          nombre: archivo,
          fecha: new Date(),
          size: 'N/A'
        };
      }
    });
    lista.sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
    res.json(lista);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
router.get('/backups/descargar/:nombre', (req, res) => {
  const { nombre } = req.params;
  const filepath = path.join(__dirname, '..', 'backups', nombre);
  if (!fs.existsSync(filepath)) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }
  res.download(filepath, nombre);
});

// Eliminar backup
router.delete('/backups/:nombre', (req, res) => {
  const { nombre } = req.params;

  const filepath = path.join(
    __dirname,
    '..',
    'backups',
    nombre
  );

  if (!fs.existsSync(filepath)) {
    return res.status(404).json({
      error: 'Archivo no encontrado'
    });
  }

  fs.unlink(filepath, (err) => {
    if (err) {
      return res.status(500).json({
        error: 'No se pudo eliminar el archivo'
      });
    }

    res.json({
      mensaje: 'Backup eliminado correctamente'
    });
  });
});
module.exports = router;