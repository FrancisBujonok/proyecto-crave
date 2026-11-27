namespace Crave.Services;

// Las reglas de las fotos que se suben desde el panel. No toca la base de datos, así se puede probar sola.
// El panel achica y convierte cada foto a JPEG antes de mandarla (ver admin.js), así que acá solo se revisa
// que lo recibido sea de verdad un JPEG y no pese de más.
public static class ImagenesReglas
{
    public const int TamanoMaximo = 800 * 1024;   // 800 KB (una foto de 1000 px en JPEG pesa entre 80 y 250 KB)

    // Un JPEG empieza siempre con los bytes FF D8 FF. Revisarlo evita guardar cualquier otro archivo
    // (un SVG con código, un HTML...) con la excusa de que es una foto.
    public static bool EsJpeg(byte[] datos)
    {
        return datos.Length > 3 && datos[0] == 0xFF && datos[1] == 0xD8 && datos[2] == 0xFF;
    }

    // Revisa lo recibido. Devuelve el motivo si está mal, o null si se puede guardar.
    public static string? MotivoInvalido(byte[] datos)
    {
        if (datos.Length == 0)
            return "No llegó ninguna foto.";
        if (datos.Length > TamanoMaximo)
            return "La foto pesa demasiado (máximo 800 KB).";
        if (!EsJpeg(datos))
            return "La foto tiene que ser un JPEG.";
        return null;
    }

    // La dirección con la que la carta pide la foto. "version" cambia con cada foto nueva, así los celulares
    // no se quedan con la vieja guardada.
    public static string Direccion(string productoId, long version)
    {
        return "/api/imagenes/" + Uri.EscapeDataString(productoId) + "?v=" + version;
    }
}
