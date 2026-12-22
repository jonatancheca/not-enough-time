<script setup lang="ts">
import '~/assets/css/privacy-storage.css'

const personal = useRuntimeConfig().public.personalServer === true || String(useRuntimeConfig().public.personalServer) === 'true'
useSeoMeta({
  title: 'Aviso de privacidad · Not Enough Time',
  description: 'Qué datos de YouTube consulta la aplicación, cómo guarda tu conexión y cómo borrar tus datos.'
})
</script>

<template>
  <div class="min-h-screen bg-slate-50 text-slate-800">
    <main class="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <NuxtLink
        to="/"
        class="inline-flex min-h-10 items-center rounded-md text-sm font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 transition hover:text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-600"
      >
        Volver a Not Enough Time
      </NuxtLink>

      <article class="mt-6 rounded-md border border-slate-200 bg-white p-5 shadow-soft sm:p-8">
        <header class="border-b border-slate-200 pb-6">
          <p class="text-sm font-semibold uppercase tracking-wide text-red-600">
            Not Enough Time
          </p>
          <h1 class="mt-2 text-3xl font-semibold text-slate-950">
            Aviso de privacidad
          </h1>
          <p class="mt-3 text-sm text-slate-500">
            Última actualización: 1 de diciembre de 2026.
          </p>
        </header>

        <div class="space-y-8 pt-6 leading-7">
          <section aria-labelledby="privacy-scope">
            <h2 id="privacy-scope" class="text-xl font-semibold text-slate-950">
              Alcance
            </h2>
            <p class="mt-3">
              Not Enough Time es una aplicación personal, disponible para las personas autorizadas. Mide la carga de publicación y estima el tiempo pendiente
              por canal y tipo de vídeo a partir de tus «Me gusta» y de tu avance en Mis Shorts, sin consultar el historial de reproducción de YouTube.
              Este aviso no supone que Google o YouTube hayan aprobado un lanzamiento público ni
              certificado el cumplimiento de sus políticas.
            </p>
            <p class="mt-3">
              Su uso también está sujeto a los
              <NuxtLink
                to="/terms/"
                class="inline-flex min-h-6 items-center py-1 font-semibold text-red-700 underline underline-offset-4"
              >términos de uso de Not Enough Time</NuxtLink>.
            </p>
          </section>

          <section aria-labelledby="privacy-derived-metrics">
            <h2 id="privacy-derived-metrics" class="text-xl font-semibold text-slate-950">
              Métricas propias
            </h2>
            <p class="mt-3">
              Carga de publicación, ranking, porcentajes por canal, categorías por orientación y emisiones en directo,
              ritmo diario, comparación con capacidad y tiempo pendiente estimado son cálculos de Not Enough Time. YouTube
              no proporciona, aprueba ni certifica esas métricas. La aplicación no se abrirá al
              público mientras su revisión de políticas siga pendiente.
            </p>
          </section>

          <section aria-labelledby="privacy-access">
            <h2 id="privacy-access" class="text-xl font-semibold text-slate-950">
              Acceso a Google y YouTube
            </h2>
            <p class="mt-3">
              Para consultar tus suscripciones, vídeos y «Me gusta», la conexión inicial solicita el permiso
              <code class="break-all rounded bg-slate-100 px-1 py-0.5 text-sm">https://www.googleapis.com/auth/youtube.readonly</code>.
            </p>
            <p class="mt-3">
              Se consultan el identificador del canal asociado a la cuenta, sus suscripciones y
              metadatos de publicaciones necesarios para calcular la carga: identificadores,
              títulos, canales, miniaturas, fechas, duraciones y estado de emisiones en directo.
              También se consulta la orientación de los vídeos cuando está disponible. El reproductor oficial usa la sesión de YouTube del navegador.
            </p>
            <p class="mt-3">
              Al votar en Mis Shorts o Mis vídeos, o guardar en una lista desde Mis vídeos, la aplicación solicita el permiso adicional
              <code class="break-all rounded bg-slate-100 px-1 py-0.5 text-sm">youtube.force-ssl</code> para registrar el voto, añadir el vídeo a la lista elegida o reordenar un episodio en YouTube. «Podcasts» usa tu lista existente. «watch later - propia» se crea como lista privada la primera vez que la usas.
              Mis vídeos consulta el contenido de «Podcasts» y «watch later - propia». Dar «Me gusta» desde una tarjeta retira el vídeo de «watch later - propia» si estaba guardado. Mis podcasts consulta tu lista «Podcasts» y los «Me gusta» para mostrar los episodios pendientes. Puedes reordenar o retirar episodios de la lista de YouTube con el permiso de escritura. Al empezar a reproducir un episodio en Mis podcasts, se mueve al primer puesto de la lista con el permiso de escritura de YouTube.
              El token de escritura es temporal y se conserva en la memoria de la pestaña. La aplicación guarda el punto de reproducción del Short actual. Al pulsar «Siguiente», guarda el identificador y la fecha de publicación del Short que dejas para estimar qué Shorts has visto.
            </p>
            <p class="mt-3">
              Al reproducir aquí en Mis vídeos o Mis podcasts, se guardan el identificador del vídeo, el segundo de reproducción y la fecha del último avance para poder continuar.
              El punto de reanudación se borra al empezar desde el principio, al alcanzar el 95 % o al terminar. No se registra el avance fuera de la aplicación.
            </p>
            <p v-if="personal" class="mt-3">
              El servidor conserva en SQLite las páginas del mosaico, las pertenencias a estas listas y los votos consultados. La caché se reutiliza durante una hora y se purga a los 30 días.
              El servidor guarda el token de renovación cifrado en SQLite y la clave en un archivo privado separado.
              Así mantiene la conexión entre visitas y obtiene tokens de acceso temporales para consultar YouTube. La primera vez que modificas YouTube, el servidor guarda también la credencial de renovación de escritura cifrada y la fecha del permiso. Puedes reutilizarlo desde tus dispositivos hasta siete días. Si caduca o Google lo revoca antes, la siguiente acción de escritura te pedirá autorización.
            </p>
            <p v-else class="mt-3">
              En la edición estática, el navegador consulta YouTube con un token de lectura temporal.
              Al recargar o cerrar la pestaña tendrás que volver a conectar la cuenta.
            </p>
          </section>

          <section aria-labelledby="privacy-storage">
            <h2 id="privacy-storage" class="text-xl font-semibold text-slate-950">
              {{ personal ? 'Datos guardados en tu servidor' : 'Datos guardados en este navegador' }}
            </h2>
            <div
              class="storage-region mt-4 overflow-x-auto rounded-sm"
              role="region"
              aria-label="Resumen de datos guardados"
              tabindex="0"
            >
              <table class="w-full border-collapse text-left text-sm">
                <thead>
                  <tr class="border-b border-slate-300 text-slate-950">
                    <th scope="col" class="px-3 py-3 font-semibold">Dato</th>
                    <th scope="col" class="px-3 py-3 font-semibold">Ubicación y duración</th>
                    <th scope="col" class="px-3 py-3 font-semibold">Borrado</th>
                  </tr>
                </thead>
                <tbody class="align-top">
                  <tr class="border-b border-slate-200">
                    <th scope="row" class="px-3 py-3">Orden de los canales, reglas por canal, identificadores de vídeos ocultados, capacidad diaria, posición en la cola de Shorts y puntos de reanudación por cuenta</th>
                    <td data-label="Ubicación y duración:" class="px-3 py-3">{{ personal ? 'SQLite en el servidor de esta instalación. Se conservan para la misma cuenta si tienes que volver a autorizarla.' : 'localStorage de este navegador. Se conservan entre visitas.' }}</td>
                    <td data-label="Borrado:" class="px-3 py-3">Desconectar</td>
                  </tr>
                  <tr class="border-b border-slate-200">
                    <th scope="row" class="px-3 py-3">Suscripciones, publicaciones e indicador de «Me gusta» de la cuenta</th>
                    <td data-label="Ubicación y duración:" class="px-3 py-3">
                      {{ personal ? 'SQLite en el servidor de esta instalación.' : 'IndexedDB de este navegador.' }} La caché se considera actual durante una hora y caduca a los 30 días sin actualizarse.
                    </td>
                    <td data-label="Borrado:" class="px-3 py-3">Desconectar</td>
                  </tr>
                  <tr v-if="personal">
                    <th scope="row" class="px-3 py-3">Token de renovación de Google</th>
                    <td data-label="Ubicación y duración:" class="px-3 py-3">Cifrado en SQLite mientras la conexión siga autorizada</td>
                    <td data-label="Borrado:" class="px-3 py-3">Desconectar</td>
                  </tr>
                  <tr v-else>
                    <th scope="row" class="px-3 py-3">Token de lectura de Google</th>
                    <td data-label="Ubicación y duración:" class="px-3 py-3">Memoria de la pestaña durante la sesión</td>
                    <td data-label="Borrado:" class="px-3 py-3">Recargar, cerrar la pestaña o desconectar</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="personal" class="mt-4">Si usas la aplicación en tu equipo, los datos se guardan en él. En la versión alojada, el correo que verifica Cloudflare Access identifica tu perfil privado y te permite acceder a los mismos datos desde tus dispositivos. El servidor consulta Gravatar con el hash SHA-256 de ese correo para mostrar tu avatar si existe. Google y YouTube procesan las solicitudes conforme a sus políticas.</p>
            <p v-else class="mt-4">
              Los datos permanecen en el dispositivo y perfil de navegador donde se usó la
              aplicación. Google y YouTube procesan las solicitudes conforme a sus propias
              condiciones y políticas.
            </p>
          </section>

          <section aria-labelledby="privacy-controls">
            <h2 id="privacy-controls" class="text-xl font-semibold text-slate-950">
              Controles de borrado
            </h2>
            <ul class="mt-3 list-disc space-y-2 pl-6">
              <li>
                <strong>Desconectar</strong> revoca el permiso actual, elimina la caché de YouTube
                y borra el orden de los canales, las reglas, la capacidad y el progreso de la cuenta conectada.
              </li>
              <li v-if="!personal">
                Los controles del navegador para borrar los datos del sitio eliminan cualquier
                almacenamiento local restante de este origen.
              </li>
              <li>
                También puedes retirar el acceso desde la
                <a
                  href="https://security.google.com/settings/security/permissions"
                  target="_blank"
                  rel="noreferrer"
                  class="inline-flex min-h-6 max-w-full flex-wrap items-center py-1 font-semibold text-red-700 underline underline-offset-4"
                >configuración de seguridad de Google<span class="sr-only"> (se abre en una pestaña nueva)</span></a>.
                {{ personal ? 'Al detectar que Google ha invalidado el permiso, se eliminan la credencial y la caché. Puedes reconectar la misma cuenta o borrar los ajustes al desconectar.' : 'La aplicación elimina los datos vinculados cuando detecta la revocación.' }}
              </li>
              <li v-if="personal">
                La instalación alojada guarda copias diarias en el servidor y en Cloudflare R2 durante siete días.
                Al restaurar una copia se excluyen las conexiones borradas después de su creación.
              </li>
            </ul>
          </section>

          <section aria-labelledby="privacy-limits">
            <h2 id="privacy-limits" class="text-xl font-semibold text-slate-950">
              Limitaciones
            </h2>
            <p v-if="personal" class="mt-3">La conexión puede requerir consentimiento de nuevo si Google invalida la autorización. Las publicaciones se actualizan al solicitarlo y cada seis horas mientras la cuenta esté conectada.</p>
            <p v-else class="mt-3">
              No existe sincronización entre dispositivos, autorización persistente ni
              actualización en segundo plano. Cada navegador conserva su propia configuración y
              Google puede exigir una nueva autorización cuando el token caduque o se recargue la
              aplicación.
            </p>
          </section>

          <section aria-labelledby="privacy-contact">
            <h2 id="privacy-contact" class="text-xl font-semibold text-slate-950">
              Contacto y referencias
            </h2>
            <p class="mt-3">
              Para dudas o solicitudes sobre este proyecto, abre una incidencia en el
              <a
                href="https://github.com/jonatancheca/not-enough-time/issues"
                target="_blank"
                rel="noreferrer"
                class="inline-flex min-h-6 max-w-full flex-wrap items-center py-1 font-semibold text-red-700 underline underline-offset-4"
              >repositorio de Not Enough Time<span class="sr-only"> (se abre en una pestaña nueva)</span></a>.
            </p>
            <ul class="mt-3 list-disc space-y-2 pl-6">
              <li>
                <NuxtLink
                  to="/terms/"
                  class="inline-flex min-h-6 max-w-full flex-wrap items-center py-1 font-semibold text-red-700 underline underline-offset-4"
                >Términos de uso de Not Enough Time</NuxtLink>
              </li>
              <li>
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noreferrer"
                  class="inline-flex min-h-6 max-w-full flex-wrap items-center py-1 font-semibold text-red-700 underline underline-offset-4"
                >Política de privacidad de Google<span class="sr-only"> (se abre en una pestaña nueva)</span></a>
              </li>
              <li>
                <a
                  href="https://www.youtube.com/t/terms"
                  target="_blank"
                  rel="noreferrer"
                  class="inline-flex min-h-6 max-w-full flex-wrap items-center py-1 font-semibold text-red-700 underline underline-offset-4"
                >Términos del Servicio de YouTube<span class="sr-only"> (se abre en una pestaña nueva)</span></a>
              </li>
              <li>
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noreferrer"
                  class="inline-flex min-h-6 max-w-full flex-wrap items-center py-1 font-semibold text-red-700 underline underline-offset-4"
                >Política de datos de usuario de los servicios API de Google<span class="sr-only"> (se abre en una pestaña nueva)</span></a>
              </li>
            </ul>
          </section>
        </div>
      </article>
    </main>
  </div>
</template>
