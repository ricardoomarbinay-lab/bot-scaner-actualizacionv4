# NovaCentinel Bot

Bot de Discord para **NovaCentinel - Scanner FiveM**. Incluye tickets, autorole,
moderación, seguridad automática y logs completos del servidor.

## Funciones

- 🎫 **Tickets con botones**: panel, canal privado por usuario, añadir usuarios,
  cerrar y transcripción.
- 👋 **Autorole + bienvenida**: asigna automáticamente el rol Miembro y publica
  una tarjeta V2 al entrar.
- 👑 **Solicitudes de owners**: buzón público, aprobación solo `OWNER_ID` y
  carpeta privada con el brief para el agente.
- 🛡️ **Moderación**: `/ban`, `/kick`, `/timeout`, `/clear`, `/slowmode`.
- 🛰️ **Comandos del escáner**: `/version`, `/descargar`, `/estado`, `/comandos`,
  `/soporte`.
- 🚨 **Seguridad** (ver abajo): antihack de estafas, antispam y anti-dox.
- 📋 **Logs**: cada acción del servidor queda registrada en un canal configurable.
- ⚙️ **Utilidades**: `/ping`, `/ayuda`, `/panel`, `/logs`, `/seguridad`.

## 🎫 Sistema de tickets

Panel en Components V2 con menú de categorías y formulario modal. Categorías:

| Categoría | Uso |
|---|---|
| 🤝 Partner | Alianzas, colaboraciones y partnerships |
| 🏢 Enterprise | Planes y licencias para empresas/servidores grandes |
| 🛠️ Custom | Desarrollos, integraciones o configuraciones a medida |
| ❓ Dudas | Ayuda general con el escáner o la instalación |
| 📩 Otros | Cualquier otra consulta |

Cada ticket:
- Se crea en un canal privado con numeración (`#0001`), categoría, asunto,
  descripción y contacto.
- Se agrupa automáticamente en una **categoría propia por tipo**:
  `🤝・Partner`, `🏢・Enterprise`, `🛠️・Custom`, `❓・Dudas`, `📩・Otros`.
  La categoría se crea la primera vez que se abre un ticket de ese tipo.
- El canal lleva el emoji del tipo: `🏢・0001-enterprise`.
- Si ya no quedan tickets en una categoría de tipo, el bot la elimina
  automáticamente.
- Permisos solo para el solicitante y el staff.
- Botones de **Añadir usuario** y **Cerrar**.
- Un ticket abierto por persona.
- Al cerrar: confirmación, transcripción `.txt` al canal de transcripciones
  configurado (o al canal de logs) y borrado del canal.
- Los movimientos se registran en el canal de logs y en `#tickets-abiertos`.

Comandos:

- `/ticket panel` — republica el panel.
- `/ticket stats` — abiertos, históricos, cerrados y por categoría.
- `/ticket info` — datos del ticket actual.
- `/ticket diagnostico` — permisos, categoría y último error.
- `/ticket transcript canal:#canal` — elige dónde guardar las transcripciones.

Variable de entorno opcional: `TICKET_TRANSCRIPT_CHANNEL_ID`.

## 👑 Solicitudes de owners

El bot crea automáticamente:

- Categoría `👑・owners`.
- Canal público `📨・solicitudes`.

Cualquier usuario puede escribir un pedido (agregar, eliminar o cambiar algo del
Discord o del bot). El bot:

1. Convierte el mensaje en una **solicitud numerada** (`#0001`) y borra el
   mensaje original.
2. La deja acumulada en el canal de solicitudes.
3. Muestra botones **✅ Aprobar** y **❌ Rechazar**. Solo `OWNER_ID` puede usarlos.
4. Si se rechaza, no se crea nada.
5. Si se aprueba, crea una carpeta privada `🧠・sol-0001` dentro de la categoría
   owners, con:
   - El pedido original completo.
   - Los adjuntos como links.
   - Un **prompt listo para copiar** con contexto y requisitos para el agente.
   - Aviso por DM al owner con el prompt y el link.

La carpeta privada queda visible solo para el owner y el bot, y se acumula una
por solicitud aprobada.

## 💡 Sugerencias con votación

1. Configurá el canal con `/sugerencias canal #canal`.
2. Cada mensaje que escriba un usuario en ese canal se transforma en una tarjeta
   del bot con el texto y los adjuntos.
3. El mensaje original se borra.
4. El bot agrega **botones ✅ / ❌ con contador**, estilo poll.
5. **Un voto por persona y no se puede cambiar.** Si vuelve a tocar, el bot le
   dice que ya votó.
6. `/sugerencias stats` muestra el historial.
7. `/votos` (solo `OWNER_ID`) lista las últimas votaciones y
   `/votos numero:2` muestra exactamente quién votó a favor y en contra.

Se re-suben hasta 3 adjuntos (máx. 8 MB cada uno); el resto queda como link.
Los mensajes con dox o estafa no se replican: los maneja la seguridad.

Variable opcional: `SUGGESTION_CHANNEL_ID`.

> Los votos se guardan en `data/state.json`. Para que sobrevivan a los deploys
> necesitás un volumen persistente en Railway (ver abajo).

## 👋 Bienvenida avanzada

- Tarjeta moderna con Components V2: identidad **NovaCentinel**, encabezado de
  marca, avatar, **mención real al nuevo miembro**, número de miembro,
  antigüedad de la cuenta, separadores y accesos rápidos a Reglas, Ticket y
  Preguntas frecuentes.
- El rol Miembro se asigna automáticamente con el ID fijo
  `1581177840634826834`, aunque no configures ninguna variable.
- Canal configurable con `/bienvenida canal #canal`.
- `/bienvenida test` envía una vista previa.
- `/bienvenida activar` / `desactivar` controla el mensaje (el autorole sigue).
- `/bienvenida estado` muestra la configuración.

Variables opcionales: `WELCOME_CHANNEL_ID`, `WELCOME_ENABLED`.

## 🎨 Interfaz

Todos los mensajes ricos del bot usan **Components V2** (EmbedV2): paneles,
tickets, sugerencias, bienvenidas, respuestas de comandos y logs. No se envían
embeds clásicos.

## Seguridad

### Antihack (siempre activo)
Analiza cada mensaje: texto, embeds, reenviados, adjuntos y capturas con OCR.

Detecta:
- Estafas de MrBeast, nitro gratis, Steam gifts, casinos, cripto, airdrops,
  "fuiste seleccionado", verificación falsa, QR de login, soporte falso, etc.
- Links de phishing (`dlscord`, `discord-gift`, `grabify`, `iplogger`, etc.) y
  acortadores usados con gancho de estafa.
- Archivos ejecutables (`.exe`, `.scr`, `.bat`, `.msi`, `.jar`, `.ps1`, `.apk`...).
- Capturas de estafa (OCR) y hashes de imágenes ya detectadas.
- Patrón de cuenta hackeada: mención + 2 capturas sin texto, o reenviado con
  captura y mención.

Acción: **borra el mensaje, aísla 1 hora** (spam: 2 horas), avisa por DM y
registra en el canal de logs.

### Anti-dox (siempre activo)
Detecta datos personales y actúa en el mismo instante:

- DNI con etiqueta (`DNI: 12.345.678`) o con formato punteado (`12.345.678`).
- CUIL/CUIT con o sin guiones (`20-12345678-9`).
- Teléfonos (`+54 9 11...`, `tel: ...`, WhatsApp).
- Direcciones (`vive en ...`, `domicilio ...`, `Av. Corrientes 1234`).
- Nombre completo etiquetado (`nombre completo: ...`).
- Nombre + apellido junto a un número de documento.
- Amenazas de dox (`te voy a doxear`, `tengo tu DNI`, etc.).
- Capturas que contengan estos datos (OCR).

Acción: **banea con motivo `Dox`, borra el mensaje y purga hasta 7 días de sus
mensajes**. Si la jerarquía impide el ban, aplica 28 días de aislamiento y lo
reporta. El staff está exento.

> ⚠️ El anti-dox es agresivo a propósito. Probá tus casos con
> `/seguridad probar <texto>` antes de confiar en él. No banea por decir solo
> "nombre" o "DNI": hace falta un dato concreto.

### Spam (siempre activo)
- 7 mensajes en 8 segundos.
- El mismo mensaje 4 veces en 30 segundos.
- El mismo mensaje en 3 canales (se trata como hackeo).
- 8 o más menciones en un solo mensaje.

Acción: borra, aísla 2 horas (o 1 hora si es el mismo link/imagen en varios
canales) y registra.

## Logs

Canal por defecto: `#staff-logs`. Se puede cambiar con `/logs canal #canal`
(queda guardado en `data/state.json`). Para que sobreviva a redeploys en Railway,
configurá también `LOG_CHANNEL_ID` en las variables de entorno.

Se registran, por categoría:

- **Bans, kicks y timeouts**: bans, unban, kick, timeout.
- **Canales**: creación, edición y borrado.
- **Roles**: creación, edición, borrado y cambios de roles de miembros.
- **Mensajes**: mensajes borrados (con contenido y adjuntos) y editados.
- **Servidor**: cambios del servidor, invitaciones, webhooks, bots agregados,
  entradas/salidas y apodos.
- **Voz**: entradas, salidas y cambios de canal.
- **Seguridad**: cada sanción del antihack/antispam/anti-dox con evidencia.

Comandos: `/logs canal`, `/logs activar`, `/logs desactivar`,
`/logs categoria`, `/logs estado`, `/logs test`, `/seguridad estado`,
`/seguridad diagnostico`, `/seguridad probar`.

### Diagnóstico del anti-dox

Si un mensaje de prueba no dispara el anti-dox:

1. Ejecutá `/seguridad diagnostico`. Muestra si el intent de contenido está activo,
   si el módulo escucha, si **tu cuenta está exenta** y las últimas detecciones y
   errores.
2. Recordá que el staff, administradores y dueños están exentos: probá con una
   cuenta normal o usá `/seguridad probar`.
3. Para ver cada mensaje analizado en consola, poné `SECURITY_DEBUG=true` en las
   variables de entorno. Railway mostrará `[anti-dox] usuario: DETECTADO (...)`
   o `sin coincidencia`.

## Requisitos (importante)

En el Developer Portal → tu app → **Bot**:

1. **Server Members Intent** ✅
2. **Message Content Intent** ✅
3. **Presence Intent** opcional (no se usa)
4. Bot invitado con **Administrador** (o al menos Gestionar canales, roles,
   mensajes, expulsar/banear, aislar miembros, ver auditoría y gestionar
   servidor).

Sin **Message Content Intent** el bot no arranca: Discord lo rechaza.

## Probar en local

```powershell
cd nova-bot
npm install
Copy-Item .env.example .env
# editá .env y pegá DISCORD_TOKEN
npm start
```

## Deploy 24/7 en Railway (recomendado)

1. **Resetear el token** en el Developer Portal → Bot → Reset Token.
2. Activá los dos intents de arriba.
3. Subí la carpeta `nova-bot` a un repositorio privado de GitHub.
4. En <https://railway.app> → **New Project → Deploy from GitHub repo**.
5. Variables:
   - `DISCORD_TOKEN` = token nuevo
   - `GUILD_ID` = `1581173428768219277`
   - `OWNER_ID` = tu ID de usuario (para que solo vos cambies `/logs`)
   - `LOG_CHANNEL_ID` = `1581177953549557821` (o el canal que elijas)
   - `TICKET_TRANSCRIPT_CHANNEL_ID` = ID del canal de transcripciones
     (opcional; si falta, se usa el canal de logs)
   - `SUGGESTION_CHANNEL_ID` = ID del canal de sugerencias (opcional; se
     detecta por nombre si no está)
   - `WELCOME_CHANNEL_ID` = ID del canal de bienvenidas
   - `OCR_ENABLED` = `true`
   - `SECURITY_SCAN_ON_START` = `false` (ponelo en `true` solo si querés que
     revise mensajes viejos al arrancar)
6. Railway detecta Node y ejecuta `npm start` solo.

> Los archivos de `data/` se pierden en cada deploy. Por eso el canal de logs y
> los hashes importantes deben salir de variables de entorno.

## 💾 Persistencia en Railway (importante para los votos)

El bot guarda en `data/state.json`:

- Los votos y quién votó cada sugerencia.
- El contador y los tickets abiertos.
- El canal de sugerencias, bienvenida y transcripciones elegido con comandos.

Sin volumen, ese archivo se borra en cada deploy. Para que sea permanente:

1. En Railway abrí el servicio del bot.
2. **Settings → Volumes → New Volume**.
3. Mount path: `/app/data`.
4. Redeploy.

Al arrancar no tiene que aparecer el aviso `Railway sin volumen`. Si montás el
volumen en otra ruta, configurá `DATA_DIR` con esa ruta.

## Configuración

- `src/config.js` → IDs de canales/roles, datos del escáner, flags de seguridad.
- `.env` → token, owner, log channel e interruptores.

## Estructura

```
nova-bot/
├── src/
│   ├── index.js               # cliente, intents, eventos, comandos
│   ├── commands.js            # moderación, info, escáner
│   ├── commands-security.js   # /seguridad
│   ├── tickets.js             # panel, categorías, ciclo del ticket
│   ├── welcome.js             # tarjeta de bienvenida + autorole
│   ├── suggestions.js         # sugerencias con votación
│   ├── owners.js              # buzón y aprobación de solicitudes
│   ├── logs.js                # logs del servidor + /logs
│   ├── config.js              # IDs y ajustes
│   ├── store.js               # persistencia en data/state.json
│   └── security/
│       ├── patterns.js        # regex de estafa, spam y dox
│       ├── antihack.js        # detección + sanción
│       ├── antidox.js         # ban + borrado inmediato
│       └── ocr.js             # lectura de capturas (tesseract)
├── .env.example
└── package.json
```

## Seguridad del bot

- Nunca subas `.env` al repo (está en `.gitignore`).
- Si el token se filtra, resetealo y actualizá la variable en el host.
- `data/` está ignorado por git.
