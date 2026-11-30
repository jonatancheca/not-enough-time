# Not Enough Time

Not Enough Time calcula la **carga de publicación** de los canales de YouTube a
los que está suscrita una cuenta y la compara con su capacidad diaria. La carga
es el tiempo que publican esos canales dentro de ventanas móviles de 24 horas,
7 días y 30 días.

**Ranking por canal** y **Vídeos recientes** muestran 10 resultados por página. El ranking incluye todas las suscripciones, permite editar las reglas en cada fila y recuerda en cada dispositivo si se deja plegado. Cada lista conserva su propia página. Al cambiar el periodo de vídeos, vuelves a la primera página de ese periodo.

En **Vídeos recientes**, «Vídeos» muestra los horizontales y es el filtro inicial. «Shorts» muestra los verticales de cualquier duración. «Todos» incluye también los cuadrados y las publicaciones de orientación desconocida. «No quiero verlo» guarda el ID por cuenta en SQLite en el servidor personal y lo oculta en recientes y en Mis Shorts. Puedes deshacer durante 10 segundos o recuperar el vídeo en «Ocultados» mientras esté dentro del periodo seleccionado.

La aplicación estima el **tiempo pendiente** por canal sin consultar el historial de
reproducción. Para cada tipo incluido (Shorts, vídeos horizontales y directos), toma el vídeo
publicado más recientemente con tu «Me gusta» en los últimos 30 días y suma la
duración de las publicaciones posteriores del mismo tipo. En **Ranking por canal**, abre el total de un canal para ver sus referencias. Si un tipo carece
de referencia, el panel indica «Sin referencia». Si solo algunos tipos tienen
referencia, muestra el total parcial.

**Mis Shorts** reúne las publicaciones verticales de los últimos 30 días de los canales incluidos que permiten Shorts. En el ranking, marca los formatos que quieres ver de cada canal. «Ver todos» incluye cualquier formato y se activa al quitar la última marca. «Excluir canal» conserva la selección para cuando vuelvas a incluirlo. Usa la altura y anchura que comunica YouTube, admite cualquier duración y omite directos. Al entrar consulta el último «Me gusta» por fecha de voto entre los verticales disponibles de canales visibles. Con una referencia nueva, empieza en la primera publicación posterior al vídeo votado. Con la misma referencia, reanuda en el punto guardado. Sin votos ni progreso, empieza por el vertical más antiguo. En el servidor personal puedes reanudar en otro dispositivo. La edición estática guarda el progreso en el navegador. «Siguiente» y el final del vídeo avanzan la cola. «Me gusta en YouTube» mantiene el vídeo en reproducción y cuenta al volver a la cola. La PWA se instala desde el navegador y abre directamente el reproductor.

El proyecto se encuentra en una fase personal, limitada al responsable y a
usuarios de prueba autorizados en Google Cloud. No se presenta como un producto
público ni como una integración aprobada o auditada por Google o YouTube.

La carga de publicación, el ranking, el tiempo pendiente estimado, los porcentajes por canal, las categorías
por orientación, el ritmo diario y la comparación con capacidad son métricas
propias de Not Enough Time. YouTube no las proporciona, aprueba ni certifica.

## Instalación personal en homelab01

El despliegue privado usa Nuxt, una base SQLite exclusiva y Cloudflare Access. Comparte reglas, minutos y progreso entre dispositivos y renueva la conexión de YouTube desde el servidor. La guía incluye el servicio systemd, las rutas de los datos y la configuración OAuth. [Despliegue personal](./docs/homelab.md).

Las instrucciones siguientes describen la edición estática y su almacenamiento en el navegador.

## Arquitectura y lenguaje del dominio de la edición estática

Es una aplicación Nuxt estática desplegada en GitHub Pages. La autorización se
realiza en el navegador mediante el token model de Google Identity Services y
las peticiones REST se envían directamente a YouTube Data API. No existe un
backend de la aplicación.

- [Glosario del dominio](./CONTEXT.md)
- [ADR sobre el tiempo pendiente estimado](./docs/adr/0002-estimar-pendiente-con-me-gusta.md)
- [ADR: integración de YouTube solo en el navegador](./docs/adr/0001-use-browser-only-youtube-integration.md)
- [Aviso de privacidad de la aplicación](https://jonatancheca.github.io/not-enough-time/privacy/)
- [Términos de uso](https://jonatancheca.github.io/not-enough-time/terms/)
- [Revisión de cumplimiento de YouTube API](./docs/compliance/youtube-api-review.md)

## Requisitos

- Node.js 22.
- pnpm 10.33.4, versión fijada en `package.json`.
- Un proyecto de Google Cloud para configurar OAuth y YouTube Data API.
- Chromium de Playwright solo para ejecutar el smoke E2E.

## Configurar Google Cloud desde cero

### 1. Crear el proyecto y activar YouTube Data API

1. Crea o selecciona un proyecto en [Google Cloud Console](https://console.cloud.google.com/).
2. Abre **APIs y servicios > Biblioteca**.
3. Busca **YouTube Data API v3** y actívala para el proyecto.
4. Revisa la cuota del proyecto en **APIs y servicios > YouTube Data API v3 > Cuotas**.

La aplicación usa OAuth para peticiones autenticadas. No necesita una API key
privada para leer los datos de la cuenta conectada.

### 2. Configurar Google Auth Platform

En **Google Auth Platform** del mismo proyecto:

1. Completa **Branding** con el nombre de la aplicación, correo de soporte y los
   datos que solicite Google.
2. En **Audience**, usa el estado **Testing** para esta fase personal y añade
   explícitamente cada cuenta que vaya a probar la aplicación.
3. En **Data Access**, añade el permiso de lectura y el permiso opcional que Google solicita al votar:

   ```text
   https://www.googleapis.com/auth/youtube.readonly
   https://www.googleapis.com/auth/youtube.force-ssl
   ```

4. No publiques la aplicación para una audiencia general como parte de esta
   configuración. Un lanzamiento público requiere una revisión separada de
   políticas, branding, dominio, privacidad y posible verificación.

Consulta la documentación oficial sobre [audiencia y usuarios de prueba](https://support.google.com/cloud/answer/15549945)
y el [token model de Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model).
Testing admite como máximo 100 usuarios añadidos explícitamente. Las
autorizaciones de scopes no básicos caducan a los 7 días. Estos límites no
equivalen a una verificación para lanzamiento público.

### 3. Crear el OAuth Client ID web

1. Abre **Google Auth Platform > Clients**.
2. Crea un cliente de tipo **Web application**.
3. Añade estos **Authorized JavaScript origins**:

   ```text
   http://127.0.0.1:3070
   http://localhost:3070
   https://jonatancheca.github.io
   ```

   Un origen contiene protocolo, host y puerto, pero no rutas. Por eso el origen
   de GitHub Pages no incluye `/not-enough-time/`.

4. Para desarrollo local con SQLite, añade `http://127.0.0.1:3070/api/personal/callback` a **Authorized redirect URIs**. La edición estática recibe la respuesta mediante el callback JavaScript.
5. Copia el Client ID terminado en `.apps.googleusercontent.com`.

Guía oficial: [obtener y configurar un OAuth Client ID web](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).

### 4. Configurar variables

Copia `.env.example` a `.env` y asigna el Client ID:

```dotenv
NUXT_PUBLIC_GOOGLE_CLIENT_ID=1234567890-ejemplo.apps.googleusercontent.com
NUXT_PUBLIC_USE_YOUTUBE_MOCK=false
```

`NUXT_PUBLIC_GOOGLE_CLIENT_ID` es configuración pública: Nuxt la incorpora al
bundle que recibe el navegador. Un OAuth Client ID web identifica la aplicación
y no es un secreto.

Nunca guardes en `.env`, GitHub Actions, el repositorio ni el bundle:

- un OAuth client secret;
- access tokens o refresh tokens;
- una API key privada.

`NUXT_PUBLIC_USE_YOUTUBE_MOCK=true` habilita el fixture solo durante desarrollo.
Los builds de producción ignoran este modo.

## Desarrollo local con SQLite

Usa Node.js 24 y guarda el JSON del cliente OAuth web en `~/.config/not-enough-time/google.json` dentro de tu perfil de usuario. La app acepta el JSON descargado de Google o el formato de homelab01. Para este puerto, registra el origen `http://127.0.0.1:3070` y el retorno exacto `http://127.0.0.1:3070/api/personal/callback` en el cliente de Google.

```bash
pnpm install
pnpm dev
```

Abre `http://127.0.0.1:3070` y conecta tu cuenta de prueba una vez. Si entras por `localhost`, la app te redirige al mismo origen antes de iniciar OAuth. El servidor local crea `~/.local/share/not-enough-time/personal.sqlite3` y una clave propia en `~/.config/not-enough-time/token.key`. Guarda el token de renovación cifrado y recupera la conexión al recargar la página o reiniciar el servidor. La base local es independiente de la de homelab01.

### Probar YouTube Premium en Android

Desde la portada, abre **Probar YouTube Premium**. La página incluye un vídeo y un
Short, admite enlaces propios y funciona sin configurar OAuth. Abre la prueba en
Chrome con tu sesión de YouTube Premium y repite el mismo vídeo en incógnito.
Si ambas reproducciones carecen de anuncios, el resultado es inconcluyente.

En la prueba con Firefox de escritorio, «Ver más tarde» abrió una ventana en
blanco. Desactivar la protección antirrastreo solo para el sitio de la prueba
resolvió el problema. La reproducción sin anuncios en Android sigue pendiente de
comprobación.

Para probar desde la misma Wi-Fi con la versión estática, genera el sitio y
sirve el resultado en la dirección local del PC. Ejemplo para PowerShell:

```powershell
$env:NUXT_APP_BASE_URL = '/not-enough-time/'
pnpm generate
$env:PAGES_HOST = '192.168.1.20' # Sustituye esta IP por la del PC
node scripts/serve-pages-artifact.mjs
```

En el móvil, abre la dirección que aparece en la terminal y pulsa **Probar YouTube Premium**.

Comprobaciones disponibles:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm generate
pnpm test:artifact
pnpm exec playwright install chromium
pnpm test:e2e
```

- `pnpm test` ejecuta pruebas unitarias y de componentes sin cuenta Google real
  ni consumo de cuota.
- `pnpm generate` genera el sitio estático con el preset `github_pages` en
  `.output/public`.
- `pnpm test:artifact` debe ejecutarse después de generar y busca credenciales,
  tokens y fixtures prohibidos en el artefacto.
- `pnpm test:e2e` sirve el artefacto generado bajo `/not-enough-time/` y valida
  escritorio, 390 px y 320 px sin llamar a YouTube.

Para probar manualmente otro subpath, define `NUXT_APP_BASE_URL` durante la
generación. Ejemplo en PowerShell:

```powershell
$env:NUXT_APP_BASE_URL='/not-enough-time/'
pnpm generate
```

Ejemplo en bash:

```bash
NUXT_APP_BASE_URL=/not-enough-time/ pnpm generate
```

## Despliegue en GitHub Pages

1. En **Settings > Pages**, selecciona **GitHub Actions** como origen.
2. En **Settings > Secrets and variables > Actions > Variables**, crea la
   variable `NUXT_PUBLIC_GOOGLE_CLIENT_ID` solo para un despliegue de pruebas
   explícitamente restringido a test users. Usa una variable, no un secret: el
   valor termina siendo público en el frontend.
3. Ejecuta el workflow **Deploy GitHub Pages** manualmente o mediante un push a
   `master`, según `.github/workflows/deploy.yml`.

El workflow obtiene el base path desde `actions/configure-pages`, lo pasa como
`NUXT_APP_BASE_URL`, ejecuta lint, typecheck, pruebas, generación, escaneo del
artefacto y smoke E2E, y solo después publica `.output/public`.

El despliegue actual mantiene `NUXT_PUBLIC_GOOGLE_CLIENT_ID` sin configurar.
Por ello, la conexión real queda deshabilitada y la página muestra
“Configuración ausente”. No debe configurarse para una audiencia pública hasta
resolver el NO-GO documentado en la revisión de cumplimiento.

Con la configuración actual, las URLs son:

- aplicación: `https://jonatancheca.github.io/not-enough-time/`;
- privacidad: `https://jonatancheca.github.io/not-enough-time/privacy/`;
- términos: `https://jonatancheca.github.io/not-enough-time/terms/`;
- Authorized JavaScript origin: `https://jonatancheca.github.io`.

Si cambia el nombre del repositorio o se configura un dominio propio, GitHub
Pages proporciona otro base path al workflow. También deben actualizarse los
orígenes autorizados y URLs de Google Cloud cuando cambie el origen.

Un lanzamiento público requiere un dominio propio verificable. No debe
asumirse que el dominio compartido `github.io` satisface la verificación de
dominio de Google OAuth.

Guía oficial: [desplegar Nuxt en GitHub Pages](https://nuxt.com/deploy/github-pages).

## Datos locales y borrado en la edición estática

| Dato | Almacenamiento | Duración | Cómo se borra |
| --- | --- | --- | --- |
| Access token OAuth | Solo memoria | Hasta recarga, cierre, caducidad o desconexión | Recargar, cerrar, desconectar o borrar todos los datos |
| Reglas de contenido por canal | localStorage, por cuenta | Mientras exista consentimiento | Desconectar o “Borrar todos mis datos” |
| Identificadores de vídeos ocultados | localStorage, por cuenta | Hasta volver a mostrarlos o borrar los datos de la cuenta | «Ocultados», desconectar o «Borrar todos mis datos» |
| Posición en la cola de Shorts | localStorage, por cuenta | Hasta borrar el progreso con la cuenta | Desconectar o “Borrar todos mis datos” |
| Capacidad diaria | localStorage, por cuenta | Mientras exista consentimiento | Desconectar o “Borrar todos mis datos” |
| Suscripciones, metadatos de publicaciones e indicador de «Me gusta» de la cuenta | IndexedDB, por cuenta | Frescos 1 hora; retención máxima 30 días sin renovar | Desconectar, borrar todos los datos o borrar datos del sitio desde el navegador |

La acción **Desconectar** revoca el permiso actual y borra la caché de YouTube
de la cuenta conectada. También borra los ID ocultados, el progreso de Shorts, las reglas por canal y la capacidad diaria
asociadas a los identificadores obtenidos mediante YouTube.

La acción **Borrar todos mis datos** elimina todas las claves de localStorage
del namespace `not-enough-time:`, borra la caché de la cuenta conectada y
desconecta YouTube. Los controles del navegador para borrar datos del sitio
eliminan cualquier almacenamiento local restante del origen.

La edición estática conserva los tokens de acceso en memoria durante la sesión. Consulta el [aviso de privacidad](https://jonatancheca.github.io/not-enough-time/privacy/)
para ver los datos consultados y los enlaces a las políticas de Google y
YouTube.

## Limitaciones de la edición estática

- Sin sincronización de preferencias o caché entre dispositivos o navegadores.
- Sin refresh de datos ni autorización en segundo plano.
- Sin refresh token ni sesión OAuth persistente: una recarga o caducidad puede
  exigir una nueva autorización iniciada por la persona usuaria.
- Sin backend propio ni base de datos remota de la aplicación.
- Acceso limitado a usuarios de prueba mientras el proyecto permanezca en fase
  personal.
- Solicitud de Compliance Audit preparada, pero no enviada.
- Lanzamiento público bloqueado hasta resolver métricas derivadas, OAuth,
  dominio y branding.

## Referencias oficiales

- [YouTube Data API v3: introducción y activación](https://developers.google.com/youtube/v3/getting-started)
- [Google Identity Services: token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
- [Google OAuth 2.0 Policies](https://developers.google.com/identity/protocols/oauth2/policies)
- [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)
- [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service)
- [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies)
- [Additional policies for derived metrics and data storage](https://developers.google.com/youtube/terms/derived-metrics-policy)
- [YouTube Branding Guidelines](https://developers.google.com/youtube/terms/branding-guidelines)
