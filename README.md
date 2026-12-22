# Not Enough Time

Not Enough Time calcula la **carga de publicación** de los canales de YouTube a
los que está suscrita una cuenta y la compara con su capacidad diaria. La carga
es el tiempo que publican esos canales dentro de ventanas móviles de 24 horas,
7 días y 30 días. Las tres tarjetas de actividad muestran las horas y el número de vídeos de los formatos seleccionados, excluidos los que has marcado «No quiero verlo».

En **Actividad y capacidad diaria**, la cuarta tarjeta, después de «Últimos 30 días», muestra la capacidad diaria estimada incluso si has indicado tus minutos disponibles. La comparación con el ritmo diario usa los minutos que introduzcas o, si dejas el campo vacío, la estimación automática. La aplicación suma la duración estimada como vista entre las publicaciones elegibles de los últimos 30 días y divide entre 30. Si solo hay referencias para parte de las publicaciones, indica «Estimación parcial». Si faltan todas, muestra «Sin estimación». Un 0 introducido a mano cuenta como cero minutos disponibles.

Al actualizar desde una versión anterior, los ceros guardados pasan a automático porque 0 era el valor predeterminado. Los valores positivos se conservan.

**Canales** muestra 10 resultados por página. La lista de canales muestra las suscripciones incluidas y permite editar las reglas en cada fila. «Ver excluidos» muestra solo los canales excluidos y «Nuevos» muestra los canales sin una regla guardada; ambos filtros son excluyentes. El filtro por nombre se puede vaciar con la cruz. Al excluir un canal puedes deshacer durante 10 segundos; también puedes volver a incluirlo desde «Ver excluidos». Puedes elegir formatos concretos, excluir el canal o pulsar «Confirmar ver todos» para conservar todos los formatos. La lista empieza ordenada por ranking. Al cambiar entre ranking y nombre, recuerda la elección de cada cuenta de YouTube. El servidor personal la comparte entre dispositivos y la edición estática la guarda en ese navegador. El navegador recuerda si dejas la lista de canales plegada.

El avatar de Cloudflare o la rueda dentada abre **Configuración**. Ahí puedes elegir el tema (sistema, claro u oscuro), revisar la conexión de YouTube, consultar el resultado parcial de la sincronización y reintentarla. En la instalación alojada se muestra el correo verificado de Cloudflare Access. El servidor consulta [Gravatar](https://docs.gravatar.com/sdk/images/) con el hash SHA-256 del correo. [Cerrar sesión de Cloudflare](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user) afecta a las aplicaciones del mismo equipo y conserva la conexión de YouTube.

El ojo de **Mis vídeos** alterna entre el mosaico habitual y **Ocultados**. Aparecen los descartes explícitos de cualquier antigüedad que YouTube siga ofreciendo. Puedes reproducirlos sin cambiar su estado. «Volver a mostrar», «Me gusta» y las acciones de listas quitan el descarte al completarse y permiten seguir trabajando en el mismo mosaico. Volver a mostrar respeta los filtros del catálogo. Los descartes quedan fuera del ritmo requerido, del tiempo pendiente y de la estimación de lo visto. Guardar en una lista conserva los minutos en el cálculo.

La aplicación estima el **tiempo pendiente** por canal sin consultar el historial de
reproducción de YouTube. Para los vídeos horizontales y los directos toma la publicación más reciente con tu «Me gusta» del canal y formato en los últimos 30 días. Los Shorts comparten la referencia de **Mis Shorts** entre canales. El pendiente suma la duración de las publicaciones posteriores de cada formato. En **Canales**, pulsa «Detalles estimación» a la izquierda de las horas publicadas para ver el pendiente y sus referencias por formato. Vuelve a pulsarlo para ocultarlos. Si un tipo carece
de referencia, el panel indica «Sin referencia». Si solo algunos tipos tienen
referencia, muestra el total parcial. La franja roja superior muestra la cuota mensual del canal sobre la duración publicada entre todos los canales incluidos. La verde inferior muestra el porcentaje visto estimado de la duración elegible del propio canal. Ambas parten de la izquierda y usan el ancho completo como 100 %. Si falta la estimación, solo aparece la roja y el detalle de horas indica «Sin estimación».

**Mis Shorts** reúne las publicaciones verticales de los últimos 30 días de los canales incluidos que permiten Shorts. En **Canales**, marca los formatos que quieres ver de cada canal. «Ver todos» incluye cualquier formato y se activa al quitar la última marca. «Excluir canal» conserva la selección para cuando vuelvas a incluirlo. Usa la altura y anchura que comunica YouTube, admite cualquier duración y omite directos.

Al pulsar «Siguiente», el Short que dejas y todos los anteriores en la cola cuentan como vistos. Si tienes un «Me gusta» en un Short publicado más tarde, la cola continúa después de ese Short. Dos publicaciones simultáneas conservan su orden en la cola. Al terminar la reproducción, el Short sigue seleccionado. «Anterior» permite repasar la cola sin perder el avance. En el primer Short de la visita retrocede al Short anterior disponible más cercano con tu «Me gusta». Pulsa «Me gusta» para votar en YouTube y vuelve a pulsarlo para retirar el voto. El Short sigue en reproducción y la cola tiene en cuenta el cambio al volver. Sin votos ni progreso, la cola empieza por el Short más antiguo.

«Ver mis vídeos» abre `/videos/`. El mosaico reúne vídeos horizontales de las suscripciones que permiten ese formato y de «watch later - propia», incluidos los guardados de otros canales. Se ordenan por fecha de publicación y se cargan al desplazarse, sin límite de antigüedad. Excluye directos, «Podcasts», descartes explícitos y vídeos con «Me gusta». El servidor personal guarda las páginas consultadas en SQLite. El selector «Abrir aquí» o «Abrir en YouTube» elige el destino al pulsar una miniatura. El reproductor integrado se abre por defecto en móvil y escritorio. Al abrir un vídeo o episodio solicita pantalla completa. Durante la reproducción se ocultan el título y los controles de la aplicación para aprovechar toda la pantalla. Pausa el vídeo para volver a verlos. Se respetan las preferencias guardadas para cada uno. Desde la tarjeta, «No quiero verlo» descarta el vídeo y permite deshacer durante 10 segundos, «+podcasts» lo guarda en «Podcasts» y lo retira del mosaico, y «+ watch later» lo guarda para después y lo mantiene visible. El botón «Me gusta» de la tarjeta registra el voto en YouTube y retira el vídeo de «watch later - propia» si estaba guardado.

Al pulsar una tarjeta de «Mis vídeos», «Ocultados» o «Mis podcasts», el vídeo o episodio continúa desde su último punto de reanudación, tanto en el reproductor integrado como en YouTube. La barra roja de la miniatura muestra el progreso. La miniatura de la cabecera permite continuar el último contenido a medias disponible en esa sección. Si todos los avances son anteriores al registro de fechas, se elige el primero según el orden de la lista.

El reproductor integrado guarda la posición cada 10 segundos, al pausar y al cerrar. Si pausas y pulsas «Abrir en YouTube», el enlace incluye el segundo de la pausa. «Empezar desde el principio» borra la posición guardada. A partir del 95 % también se descarta la posición sin marcar el vídeo como visto. El servidor personal sincroniza el progreso entre dispositivos de la misma cuenta. La versión estática lo conserva en el navegador. Si abres YouTube fuera de la aplicación, el avance allí no se registra.

«Ver mis podcasts» abre `/podcasts/` y muestra los episodios en el orden de la lista «Podcasts» de YouTube. Puedes arrastrarlos o usar «Mover al primero». El selector «Abrir aquí» o «Abrir en YouTube» recuerda el destino de reproducción en el navegador. Cuando un episodio empieza a reproducirse en la vista, pasa al primer puesto. YouTube guarda los cambios una vez autorizado el permiso de escritura. Para mover episodios, selecciona el orden manual de la lista en YouTube.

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

Cada persona invitada entra con Cloudflare Access y conecta su propio canal de YouTube. Las suscripciones, reglas, cachés y el progreso pertenecen a cada perfil. Dos personas pueden seguir los mismos canales.

- [Glosario del dominio](./CONTEXT.md)
- [ADR sobre el tiempo pendiente estimado](./docs/adr/0002-estimar-pendiente-con-me-gusta.md)
- [ADR: integración de YouTube solo en el navegador](./docs/adr/0001-use-browser-only-youtube-integration.md)
- [Portada pública para Google Branding](https://not-enough-time.jonatancheca.com/)
- [Aviso de privacidad de la aplicación](https://not-enough-time.jonatancheca.com/privacy/)
- [Términos de uso](https://not-enough-time.jonatancheca.com/terms/)
- [Revisión de cumplimiento de YouTube API](./docs/compliance/youtube-api-review.md)

La web pública sirve la portada y los avisos legales de la edición personal. Para actualizarla tras editar esos textos, ejecuta `pnpm dlx wrangler deploy --config wrangler.branding.jsonc` desde la raíz con acceso a la cuenta de Cloudflare.

## Requisitos

- Node.js 24.
- pnpm 10.34.9, versión fijada en `package.json`.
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
2. Mantén el proyecto en **Testing** y registra como usuario de prueba la cuenta de Google con la que cada persona conectará YouTube. [Abrir Audience en Google Cloud](https://console.cloud.google.com/auth/audience).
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
autorizaciones de scopes no básicos caducan a los 7 días. En el servidor personal, la primera acción de escritura solicita permiso. El mismo perfil puede reutilizarlo para votos, listas y podcasts desde cualquier dispositivo hasta que caduque o Google lo invalide. Estos límites no
equivalen a una verificación para lanzamiento público.

### 3. Crear el OAuth Client ID web

1. Abre **Google Auth Platform > Clients**.
2. Crea un cliente de tipo **Web application**.
3. Añade estos **Authorized JavaScript origins**:

   ```text
   http://127.0.0.1:3070
   http://localhost:3070
   https://notenoughtime.jonatancheca.com
   ```

4. Añade los dos retornos autorizados, `http://127.0.0.1:3070/api/personal/callback` y `https://notenoughtime.jonatancheca.com/api/personal/callback`.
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
- `pnpm generate` genera el sitio estático para las pruebas de navegador en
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

La edición estática conserva los tokens de acceso en memoria durante la sesión. Consulta el [aviso de privacidad](https://not-enough-time.jonatancheca.com/privacy/)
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
