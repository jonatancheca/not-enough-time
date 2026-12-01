# Recuperar solo conexiones vigentes desde las copias de seguridad

Cada copia contiene la base de todos los perfiles. Conservamos siete días de copias privadas en homelab01 y en R2 para poder recuperar ajustes y autorizaciones de Google. La clave que permite descifrar esas autorizaciones se custodia por separado.

Una copia antigua puede contener un perfil que pidió el borrado. Cuando la base activa sigue disponible, solo se recuperan las conexiones cuya generación, perfil y canal siguen coincidiendo. Tras perder todo el servidor, cada titular debe confirmar que su conexión seguía activa sin haberse borrado desde la fecha de la copia, y Google debe aceptar su credencial antes de recuperar sus datos.
