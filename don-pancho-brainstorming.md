# Don Pancho Carniceria

Fuente de informacion: req.md.

ADMIN: El ADMIN sera la persona encargada en el establecimiento de el uso del
sistema. Se encargara de crear nuevos usuarios, en caso de ser necesario editar
usuarios existentes, borrar usuarios existentes. Crear nuevas ordenes que se
vinculen a usuarios, en caso de al momento de crear una orden para X usuario, y
X usuario no existe todavia, dentro de la misma vista para crear la orden, 
se ofrecera una opcion de ir a crear nuevo usuario, al terminar de crear el 
usuario, volver a la vista de la orden, manteniendo la persistencia de los 
cambios existentes en la orden antes de ir al crear el usuario nuevo, para asi
poder continuar con la orden ya con el nuevo usuario directamente de forma 
automatica, vinculado a esta orden.

Cada usuario, tendra podra tener ordenes vinculadas, no puede haber ordenes sin
vincular a un usuario. 

Tener acceso a administrar el inventario, agregar precios, cambiar precios,
agregar/eliminar productos.

El ADMIN podra exportar un estado de cuenta en formato PDF por periodo semanal,
tomando en cuenta el dia en el que se presiona el boton para exportar el 
estado de cuenta, periodo semanal, quincenal, mensual y anual.

El ADMIN al haber decidio el usuario, el periodo que se quiere exportar al 
estado de cuenta en formato PDF, se ofrecera en una vista nueva la posibilidad
de enviarlo directamente al numero de telefono registrado para ese usuario por
whatsapp.


