# Estimar el tiempo pendiente por canal y categoría mediante los «Me gusta»

YouTube Data API permite leer el voto actual de la persona, mientras que su historial de reproducción queda fuera del alcance de la aplicación. En los últimos 30 días usamos la fecha de publicación más reciente con «Me gusta» para cada categoría incluida de cada canal, de modo que ver cortos pueda avanzar independientemente de ver largos o directos. La ausencia de una referencia deja la categoría sin estimación y la carga de publicación sigue midiendo todas las publicaciones elegibles.
