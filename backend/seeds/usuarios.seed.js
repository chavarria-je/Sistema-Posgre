const bcrypt = require('bcryptjs');
const { Client } = require('pg');
require('dotenv').config();

const client = new Client({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

const usuarios = [
  {
    usuario: 'admin',
    password: 'admin123',
    rol: 'admin'
  },
  {
    usuario: 'operador',
    password: 'operador123',
    rol: 'operador'
  }
];

async function ejecutarSemillas() {
  try {
    await client.connect();
    console.log('Conectado a PostgreSQL');

    for (const user of usuarios) {
      const hash = await bcrypt.hash(user.password, 10);

      await client.query(`
        INSERT INTO system_usuarios (usuario, password, rol)
        VALUES ($1, $2, $3)
        ON CONFLICT (usuario) DO NOTHING
      `, [user.usuario, hash, user.rol]);

      console.log(`Usuario "${user.usuario}" creado`);
    }

    console.log('Semillas ejecutadas correctamente');
  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    await client.end();
  }
}

ejecutarSemillas();