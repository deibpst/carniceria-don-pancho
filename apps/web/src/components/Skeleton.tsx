/** Skeletons: las mismas clases (padding, medidas) que el contenido real; sin spinner ni texto visible. */
export const ListSkeleton = ({ rows = 4, actions = false }: { rows?: number; actions?: boolean }) => (
  <ul className="list" aria-busy="true" aria-label="Cargando">
    {Array.from({ length: rows }, (_, i) => (
      <li key={i} className="row" data-skeleton>
        <div className="row-main">
          <span className="skeleton">Nombre del elemento</span>
          <span className="skeleton">0000000000</span>
        </div>
        {actions && (
          <div className="row-actions">
            <div className="button skeleton">Editar</div>
          </div>
        )}
      </li>
    ))}
  </ul>
)

export const FormSkeleton = ({ fields = 2 }: { fields?: number }) => (
  <div className="form" aria-busy="true" aria-label="Cargando">
    {Array.from({ length: fields }, (_, i) => (
      <div key={i} className="field" data-skeleton>
        <span className="skeleton">Campo</span>
        <div className="input skeleton" />
      </div>
    ))}
    <div data-skeleton className="button skeleton" />
  </div>
)
