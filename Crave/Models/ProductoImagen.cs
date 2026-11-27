namespace Crave.Models;

// La foto que se subió desde el panel para un producto. Cada objeto es una fila de la tabla "producto_imagenes".
// Las fotos subidas se guardan en la base (y no como archivos) porque el servidor de Render se borra y se recrea
// en cada deploy: un archivo subido al disco se perdería. Las fotos que vienen en el repositorio (wwwroot/img/productos)
// siguen funcionando igual.
public class ProductoImagen
{
    public string ProductoId { get; set; } = "";     // el id del producto (es también la clave de esta tabla: una foto por producto)
    public byte[] Contenido { get; set; } = Array.Empty<byte>();   // los bytes del JPEG
    public DateTime ActualizadoEn { get; set; }      // cuándo se subió (se usa para que los navegadores pidan la foto nueva)
}
