# Not Enough Time

Not Enough Time calcula la **carga de publicación** de los canales de YouTube a
los que está suscrita una cuenta y la compara con su capacidad diaria. La carga
es el tiempo que publican esos canales dentro de ventanas móviles de 24 horas,
7 días y 30 días. Las tres tarjetas de actividad muestran las horas y el número de vídeos de los formatos seleccionados, excluidos los que has marcado «No quiero verlo».

En **Actividad y capacidad diaria**, introduce los minutos disponibles al día o deja el campo vacío para usar la estimación automática. La aplicación suma la duración estimada como vista entre las publicaciones elegibles de los últimos 30 días y divide entre 30. Si solo hay referencias para parte de las publicaciones, indica «Estimación parcial». Si faltan todas, muestra «Sin estimación». Un 0 introducido a mano cuenta como cero minutos disponibles.

Al actualizar desde una versión anterior, los ceros guardados pasan a automático porque 0 era el valor predeterminado. Los valores positivos se conservan.

**Canales** y **Vídeos recientes** muestran 10 resultados por página. La lista de canales muestra las suscripciones incluidas y permite editar las reglas en cada fila. «Ver excluidos» muestra solo los canales excluidos y «Nuevos» muestra los canales sin una regla guardada; ambos filtros son excluyentes. El filtro por nombre se puede vaciar con la cruz. Al excluir un canal puedes deshacer durante 10 segundos; también puedes volver a incluirlo desde «Ver excluidos». Puedes elegir formatos concretos, excluir el canal o pulsar «Confirmar ver todos» para conservar todos los formatos. La lista empieza ordenada por ranking. Al cambiar entre ranking y nombre, recuerda la elección de cada cuenta de YouTube. El servidor personal la comparte entre dispositivos y la edición estática la guarda en ese navegador. Cada lista conserva su propia página y recuerda en este navegador si la dejas plegada. Al cambiar el periodo de vídeos, vuelves a la primera página de ese periodo.

En **Vídeos recientes**, «Vídeos» muestra los horizontales y es el filtro inicial. «Shorts» muestra los verticales de cualquier duración. De entrada se ocultan los vídeos que has marcado con «Me gusta». Pulsa «mostrando sin megusta» para incluirlos en el formato y periodo seleccionados. Cada filtro respeta los tipos permitidos por canal. «Todos» reúne esos tipos e incluye publicaciones cuadradas o de orientación desconocida solo en canales que permiten todos los tipos. Los directos aparecen en «Vídeos» o «Shorts» cuando el canal permite tanto los directos como el formato seleccionado. «No quiero verlo» guarda el ID por cuenta en SQLite en el servidor personal y lo oculta en recientes y en Mis Shorts. Ese descarte se excluye del ritmo requerido, del tiempo pendiente y de la estimación de lo visto, incluida la elección del último visto. Guardar en una lista conserva los minutos en el cálculo. Puedes deshacer durante 10 segundos o recuperar el vídeo en «Ocultados» mientras esté dentro del periodo seleccionado. «+ Podcasts» añade el vídeo a tu lista de YouTube existente. «+ watch later» guarda en la lista «watch later - propia» y la crea como privada en el primer uso si hace falta. El vídeo se oculta cuando YouTube confirma que está en la lista.

La aplicación estima el **tiempo pendiente** por canal sin consultar el historial de
reproducción de YouTube. Para los vídeos horizontales y los directos toma la publicación más reciente con tu «Me gusta» del canal y formato en los últimos 30 días. Los Shorts comparten la referencia de **Mis Shorts** entre canales. El pendiente suma la duración de las publicaciones posteriores de cada formato. En **Canales**, pulsa «Detalles estimación» a la izquierda de las horas publicadas para ver el pendiente y sus referencias por formato. Vuelve a pulsarlo para ocultarlos. Si un tipo carece
de referencia, el panel indica «Sin referencia». Si solo algunos tipos tienen
referencia, muestra el total parcial. La franja roja superior muestra la cuota mensual del canal sobre la duración publicada entre todos los canales incluidos. La verde inferior muestra el porcentaje visto estimado de la duración elegible del propio canal. Ambas parten de la izquierda y usan el ancho completo como 100 %. Si falta la estimación, solo aparece la roja y el detalle de horas indica «Sin estimación».

**Mis Shorts** reúne las publicaciones verticales de los últimos 30 días de los canales incluidos que permiten Shorts. En **Canales**, marca los formatos que quieres ver de cada canal. «Ver todos» incluye cualquier formato y se activa al quitar la última marca. «Excluir canal» conserva la selección para cuando vuelvas a incluirlo. Usa la altura y anchura que comunica YouTube, admite cualquier duración y omite directos.

Al pulsar «Siguiente», el Short que dejas y todos los anteriores en la cola cuentan como vistos. Si tienes un «Me gusta» en un Short publicado más tarde, la cola continúa después de ese Short. Dos publicaciones simultáneas conservan su orden en la cola. Al terminar la reproducción, el Short sigue seleccionado. «Anterior» permite repasar la cola sin perder el avance. En el primer Short de la visita retrocede al Short anterior disponible más cercano con tu «Me gusta». Pulsa «Me gusta» para votar en YouTube y vuelve a pulsarlo para retirar el voto. El Short sigue en reproducción y la cola tiene en cuenta el cambio al volver. Sin votos ni progreso, la cola empieza por el Short más antiguo.

«Ver mis vídeos» abre `/videos/`. El mosaico reúne vídeos horizontales de las suscripciones que permiten ese formato y de «watch later - propia», incluidos los guardados de otros canales. Se ordenan por fecha de publicación y se cargan al desplazarse, sin límite de antigüedad. Excluye directos, «Podcasts», descartes explícitos y vídeos con «Me gusta». El servidor personal guarda las páginas consultadas en SQLite. Pulsar una miniatura abre el reproductor a pantalla completa. Desde la tarjeta, «No quiero verlo» descarta el vídeo y permite deshacer durante 10 segundos, «+podcasts» lo guarda en «Podcasts» y lo retira del mosaico, y «+ watch later» lo guarda para después y lo mantiene visible. El botón «Me gusta» de la tarjeta registra el voto en YouTube y retira el vídeo de «watch later - propia» si estaba guardado.

«Ver mis Shorts» y la PWA abren `/shorts/`. En el servidor personal puedes reanudar en otro dispositivo. La edición estática guarda el progreso en el navegador. «Actualizar» y el cron del servidor renuevan las publicaciones y los votos desde YouTube.

El proyecto se encuentra en una fase personal, limitada al responsable y a
usuarios de prueba autorizados en Google Cloud. No se presenta como un producto
público ni como una integración aprobada o auditada por Google o YouTube.

La carga de publicación, el ranking, el tiempo pendiente estimado, los porcentajes por canal, las categorías
por orientación, el ritmo diario y la comparación con capacidad son métricas
propias de Not Enough Time. YouTube no las proporciona, aprueba ni certifica.

## Instalar en el móvil

En Firefox para Android, abre la aplicación en una pestaña normal. Si usas el servidor personal, inicia sesión en Cloudflare Access. Abre el menú ⋮ de Firefox y pulsa **Añadir app a la pantalla de inicio** o **Instalar**, según la versión. Confirma y usa el nuevo icono si ya tenías un acceso directo que abría una pestaña. [Guía de Firefox para Android](https://support.mozilla.org/es/kb/use-web-apps-firefox-android).

En iPhone, abre la aplicación en Safari y elige **Compartir** y **Añadir a pantalla de inicio**. Si aparece la opción **Abrir como app web**, actívala. [Guía de Apple](https://support.apple.com/es-es/guide/iphone/iphea86e5236/ios).

Al arrancar desde el icono, la pantalla de inicio muestra el icono de Not Enough Time sobre fondo blanco mientras carga **Mis Shorts**. Android puede ocultar las barras del sistema en toda la aplicación. En iPhone se conserva la barra de estado.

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
3. En **Data Access**, añade el permiso de lectura y el permiso opcional que Google solicita al votar o guardar un vídeo en una lista:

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

Para probar desde la misma Wi-Fi con la versión estática, genera el sitio y
sirve el resultado en la dirección local del PC. Ejemplo para PowerShell:

```powershell
$env:NUXT_APP_BASE_URL = '/not-enough-time/'
pnpm generate
$env:PAGES_HOST = '192.168.1.20' # Sustituye esta IP por la del PC
node scripts/serve-pages-artifact.mjs
```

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
| Access token OAuth | Solo memoria | Hasta recarga, cierre, caducidad o desconexión | Recargar, cerrar la pestaña o desconectar |
| Reglas de contenido por canal | localStorage, por cuenta | Mientras exista consentimiento | Desconectar |
| Identificadores de vídeos ocultados | localStorage, por cuenta | Hasta volver a mostrarlos o borrar los datos de la cuenta | «Ocultados» o desconectar |
| Posición en la cola de Shorts | localStorage, por cuenta | Hasta borrar el progreso con la cuenta | Desconectar |
| Orden de los canales | localStorage, por cuenta | Hasta volver al orden por ranking o desconectar | Cambiar el orden o desconectar |
| Capacidad diaria | localStorage, por cuenta | Mientras exista consentimiento | Desconectar |
| Suscripciones, metadatos de publicaciones e indicador de «Me gusta» de la cuenta | IndexedDB, por cuenta | Frescos 1 hora; retención máxima 30 días sin renovar | Desconectar o borrar los datos del sitio desde el navegador |

La acción **Desconectar** revoca el permiso actual y borra la caché de YouTube
de la cuenta conectada. También borra los ID ocultados, el progreso de Shorts, el orden de los canales, las reglas por canal y la capacidad diaria
asociadas a los identificadores obtenidos mediante YouTube.

Los controles del navegador para borrar datos del sitio eliminan cualquier almacenamiento local restante del origen.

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
