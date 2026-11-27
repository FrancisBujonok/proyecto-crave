using Crave.Models;

namespace Crave.Services;

// Lo que el panel necesita de la base de datos. Los endpoints dependen de esta lista y no de la base directamente.
public interface IAdminService
{
    Task<List<PedidoAdmin>> PedidosDeHoy();
    Task<ResultadoAdmin> CambiarEstado(long id, string? estado);
    Task<ResultadoAdmin> CambiarPago(long id, bool confirmado);   // marcar o desmarcar "transferencia recibida"
    Task<List<ProductoAdmin>> Productos();
    Task<ResultadoAdmin> CambiarAgotado(string id, bool agotado);
    Task<ResultadoAdmin> CambiarPrecio(string id, int precio, int? precioPromo);   // cambia el precio normal y el de lanzamiento
    Task<List<Salsa>> Salsas();
    Task<ResultadoAdmin> CambiarSalsaAgotada(string id, bool agotado);
}
