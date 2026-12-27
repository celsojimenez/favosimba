# Manual de despliegue de Favosimba en Ubuntu (instalación limpia)

Guía paso a paso para desplegar **Favosimba** (Next.js 15 + `better-sqlite3` en modo WAL) en un servidor **Ubuntu 22.04 / 24.04 LTS** recién instalado.

## Arquitectura recomendada

```text
Internet / Red del centro
        │
        ▼ (HTTPS :443)
   Nginx (proxy inverso + TLS Let's Encrypt)
        │  X-Forwarded-For / X-Real-IP
        ▼ (HTTP localhost:3000)
   Favosimba (Next.js `next start`, gestionado por systemd)
        │
        ▼
   SQLite en modo WAL (/var/lib/favosimba/favosimba.db)
```

> **Importante sobre HTTPS y cookies de sesión:** en producción (`NODE_ENV=production`), Favosimba emite la cookie `favosimba_session` con el atributo `Secure` ([session.ts](src/lib/session.ts)). El navegador **no** enviará la cookie si accedes por `http://<IP>` sin TLS; sirve siempre la app bajo **HTTPS** (Let's Encrypt si tiene dominio público, o certificado local/proxy TLS si es intranet).

> **Instancia única:** la base de datos SQLite y el rate limiter en memoria (`60 req/min` por IP) están pensados para **una sola instancia** del proceso Node, suficiente para aulas y centros educativos.

---

## 1. Requisitos previos
- Servidor Ubuntu 22.04 LTS o 24.04 LTS con acceso `sudo`.
- Mínimo recomendado: **1 vCPU, 1–2 GB RAM, 10 GB disco**.
- Un dominio apuntando a la IP pública del servidor (p. ej. `favosimba.tucentro.es`) para emitir HTTPS automático con Let's Encrypt.

---

## 2. Actualizar el sistema e instalar paquetes base

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ca-certificates gnupg build-essential python3 sqlite3 nginx ufw
```

> `build-essential` y `python3` aseguran que `better-sqlite3` pueda compilarse si no hay binario precompilado para tu arquitectura.

### Cortafuegos básico (UFW)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

---

## 3. Instalar Node.js 22 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # Debe mostrar v22.x
npm -v
```

---

## 4. Crear usuario de sistema y directorios

```bash
sudo adduser --system --group --home /opt/favosimba --shell /bin/bash favosimba
sudo mkdir -p /opt/favosimba /var/lib/favosimba /var/backups/favosimba
sudo chown -R favosimba:favosimba /opt/favosimba /var/lib/favosimba /var/backups/favosimba
```

- `/opt/favosimba`: código fuente y build de Next.js.
- `/var/lib/favosimba`: base de datos SQLite (`favosimba.db`, `.db-wal`, `.db-shm`), separada del código.
- `/var/backups/favosimba`: copias de seguridad diarias.

---

## 5. Subir el código y configurar variables de entorno

### Opción A: Clonar desde repositorio Git

```bash
sudo -u favosimba git clone <URL_DE_TU_REPO> /opt/favosimba
```

### Opción B: Copiar desde tu máquina local (sin `node_modules` ni `.next`)

```bash
rsync -avz --exclude node_modules --exclude .next --exclude data \
  ./ ubuntu@TU_SERVIDOR:/tmp/favosimba/
sudo mv /tmp/favosimba/* /tmp/favosimba/.env.example /tmp/favosimba/.gitignore /opt/favosimba/ 2>/dev/null || true
sudo chown -R favosimba:favosimba /opt/favosimba
```

### Crear `.env.local` de producción

Genera primero un secreto aleatorio para firmar las cookies:

```bash
openssl rand -hex 32
```

Crea `/opt/favosimba/.env.local` sustituyendo `<SECRETO_GENERADO>`:

```bash
sudo -u favosimba tee /opt/favosimba/.env.local > /dev/null <<'EOF'
NODE_ENV=production
DATABASE_PATH=/var/lib/favosimba/favosimba.db
SESSION_SECRET=<SECRETO_GENERADO>
RESERVATION_TTL_MINUTES=30
USERNAME_RECYCLE_COOLDOWN_SECONDS=0
RATE_LIMIT_IP_PER_MIN=60
BCRYPT_COST=10
EOF
sudo chmod 600 /opt/favosimba/.env.local
```

> `SESSION_SECRET` es obligatorio en producción (mínimo 16 caracteres; recomendado 64 hex). Si falta, [env.ts](src/lib/env.ts) detendrá la app con un error explícito.

---

## 6. Instalar dependencias, migrar BD y compilar

```bash
cd /opt/favosimba
sudo -u favosimba npm ci
sudo -u favosimba env DATABASE_PATH=/var/lib/favosimba/favosimba.db npm run db:migrate
sudo -u favosimba npm run build
```

*(Opcional: comprobar tests unitarios antes de arrancar)*

```bash
sudo -u favosimba npm test
```

> Nota: se pasa `DATABASE_PATH` de forma explícita al comando `db:migrate` porque `tsx` no carga `.env.local` automáticamente fuera de Next.js.

---

## 7. Configurar servicio `systemd`

Crea `/etc/systemd/system/favosimba.service`:

```bash
sudo tee /etc/systemd/system/favosimba.service > /dev/null <<'EOF'
[Unit]
Description=Favosimba (Next.js)
After=network.target

[Service]
Type=simple
User=favosimba
Group=favosimba
WorkingDirectory=/opt/favosimba
EnvironmentFile=/opt/favosimba/.env.local
Environment=PORT=3000
Environment=HOSTNAME=127.0.0.1
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=favosimba

[Install]
WantedBy=multi-user.target
EOF
```

Activar y arrancar:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now favosimba
sudo systemctl status favosimba
```

Comprobar que responde en local:

```bash
curl -s http://127.0.0.1:3000/api/health
# Esperado: {"ok":true,"timestamp":...,"expiredCleaned":0}
```

---

## 8. Configurar Nginx como proxy inverso

Crea `/etc/nginx/sites-available/favosimba` sustituyendo `favosimba.tucentro.es` por tu dominio:

```bash
sudo tee /etc/nginx/sites-available/favosimba > /dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name favosimba.tucentro.es;

    client_max_body_size 2M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
EOF
```

Habilitar el sitio y recargar Nginx:

```bash
sudo ln -sf /etc/nginx/sites-available/favosimba /etc/nginx/sites-enabled/favosimba
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

> `proxy_set_header X-Forwarded-For` y `X-Real-IP` son imprescindibles para que el rate limit (`60 req/min` por IP) identifique la IP real de cada red/aula y no trate todas las peticiones como `127.0.0.1`.

---

## 9. Activar HTTPS con Let's Encrypt (Certbot)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d favosimba.tucentro.es
```

Comprobar renovación automática:

```bash
sudo certbot renew --dry-run
```

### Alternativa si es solo red local (intranet sin dominio público)
Si el servidor no tiene dominio público en Internet:
- Usa un proxy TLS con certificado interno (p. ej. **Caddy** con `tls internal` o **mkcert** instalado en los equipos del aula), porque los navegadores requieren `https://` para enviar la cookie `Secure`.
- Solo para pruebas puntuales en local (nunca producción abierta), puedes acceder mediante túnel SSH:
  ```bash
  ssh -L 3000:127.0.0.1:3000 usuario@IP_DEL_SERVIDOR
  # Abrir http://localhost:3000 en tu navegador (localhost sí permite cookie Secure)
  ```

---

## 10. Copias de seguridad seguras de SQLite (modo WAL)

**No** copies el archivo `.db` en caliente con `cp`, ya que el modo `WAL` mantiene cambios recientes en `favosimba.db-wal`. Usa el comando `.backup` de `sqlite3`:

```bash
sudo tee /etc/cron.d/favosimba-backup > /dev/null <<'EOF'
0 3 * * * favosimba /usr/bin/sqlite3 /var/lib/favosimba/favosimba.db ".backup '/var/backups/favosimba/favosimba-$(date +\%F).db'" && find /var/backups/favosimba -name 'favosimba-*.db' -mtime +14 -delete
EOF
```

Probar una copia manual ahora mismo:

```bash
sudo -u favosimba sqlite3 /var/lib/favosimba/favosimba.db ".backup '/var/backups/favosimba/test.db'"
ls -lh /var/backups/favosimba/
sudo rm /var/backups/favosimba/test.db
```

### Restaurar una copia

```bash
sudo systemctl stop favosimba
sudo rm -f /var/lib/favosimba/favosimba.db-wal /var/lib/favosimba/favosimba.db-shm
sudo cp /var/backups/favosimba/favosimba-YYYY-MM-DD.db /var/lib/favosimba/favosimba.db
sudo chown favosimba:favosimba /var/lib/favosimba/favosimba.db
sudo systemctl start favosimba
```

---

## 11. Actualizar Favosimba a una nueva versión

```bash
cd /opt/favosimba
sudo -u favosimba git pull
sudo -u favosimba npm ci
sudo -u favosimba env DATABASE_PATH=/var/lib/favosimba/favosimba.db npm run db:migrate
sudo -u favosimba npm run build
sudo systemctl restart favosimba
curl -s http://127.0.0.1:3000/api/health
```

---

## 12. Comprobaciones finales y diagnóstico

### Checklist post-despliegue
- [ ] `https://tu-dominio/api/health` responde `{"ok":true,...}`.
- [ ] Crear un enlace en borrador local no consume usuario ni falla.
- [ ] Pulsar **«Crear usuario»** muestra `<palabra><número>` y PIN de 4 dígitos.
- [ ] Guardar o **«Compartir»** consolida la cuenta, mantiene la sesión tras recargar (`F5`) y abre `/s/:shareSlug` con la cuadrícula exacta.
- [ ] Cerrar sesión e iniciar sesión con un usuario cuyo PIN empiece por `0` (si aplica) funciona correctamente.

### Ver logs en tiempo real

```bash
sudo journalctl -u favosimba -f
sudo tail -f /var/log/nginx/error.log
```

### Problemas frecuentes
| Síntoma | Causa probable | Solución |
| :--- | :--- | :--- |
| Error `SESSION_SECRET debe estar definido` | Falta o es corto en `.env.local` | Generarlo con `openssl rand -hex 32` y reiniciar `systemd`. |
| La sesión se pierde al recargar | Acceso por `http://` sin TLS | Entrar por `https://` (cookie `Secure` en producción). |
| Error `SQLITE_READONLY` o permisos | Propietario incorrecto en `/var/lib/favosimba` | `sudo chown -R favosimba:favosimba /var/lib/favosimba`. |
| Toda la clase recibe `429` a la vez | Falta `X-Forwarded-For` o límite muy bajo | Revisar cabecera en Nginx y ajustar `RATE_LIMIT_IP_PER_MIN` en `.env.local`. |
| Fallo de `better-sqlite3` al arrancar | Se cambió de versión de Node tras `npm ci` | Ejecutar `sudo -u favosimba npm rebuild better-sqlite3` y reiniciar. |
