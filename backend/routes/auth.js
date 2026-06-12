const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
require('dotenv').config();

const intentos = {};

function getClient() {
  return new Client({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
  });
}

router.post('/login', async (req, res) => {
  const ip = req.ip;
  const { usuario, password } = req.body;

  // ✅ Validar campos vacíos
  if (!usuario || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña son requeridos' });
  }

  // ✅ Sanitizar entrada
  const sanitizado = /^[a-zA-Z0-9_]+$/.test(usuario);
  if (!sanitizado) {
    return res.status(400).json({ error: 'Usuario contiene caracteres no permitidos' });
  }

  // ✅ Bloquear IP después de 5 intentos
  if (intentos[ip] && intentos[ip].count >= 5) {
    const tiempoBloqueo = 5 * 60 * 1000;
    const tiempoTranscurrido = Date.now() - intentos[ip].ultimoIntento;
    if (tiempoTranscurrido < tiempoBloqueo) {
      const minutosRestantes = Math.ceil((tiempoBloqueo - tiempoTranscurrido) / 60000);
      return res.status(429).json({
        error: `Demasiados intentos. Espera ${minutosRestantes} minuto(s)`
      });
    } else {
      intentos[ip] = { count: 0, ultimoIntento: null };
    }
  }

  const client = getClient();
  try {
    await client.connect();

    // ✅ Buscar usuario en BD
    const result = await client.query(
      `SELECT * FROM system_usuarios WHERE usuario = $1 AND activo = true`,
      [usuario]
    );

    if (result.rows.length === 0) {
      intentos[ip] = {
        count: (intentos[ip]?.count || 0) + 1,
        ultimoIntento: Date.now()
      };
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }

    const user = result.rows[0];

    // ✅ Verificar contraseña
    const valido = await bcrypt.compare(password, user.password);
    if (!valido) {
      intentos[ip] = {
        count: (intentos[ip]?.count || 0) + 1,
        ultimoIntento: Date.now()
      };
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }

    // ✅ Limpiar intentos
    intentos[ip] = { count: 0, ultimoIntento: null };

    // ✅ Generar token
    const token = jwt.sign(
      { id: user.id, usuario: user.usuario, rol: user.rol },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.json({ token, mensaje: 'Login exitoso', rol: user.rol });

  } catch (error) {
    res.status(500).json({ error: error.message });
  } finally {
    await client.end();
  }
});

module.exports = router;