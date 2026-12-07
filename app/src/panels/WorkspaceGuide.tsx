import type { Ctx, Workspace } from '../ctx';

const STEPS: Record<Workspace, [string, string]> = {
  explore: ['Busque un lugar o haga clic en un punto del mapa. Abra «Capas» para elegir qué ver.', 'Search for a place or click a map marker. Open “Map layers” to choose what to show.'],
  heat: ['Elija una fecha y mueva la hora para ver la sombra. Calcule las horas de sol para resumir un día completo.', 'Choose a date and move the time slider to see shade. Calculate daily sun hours to summarize a whole day.'],
  vuln: ['Elija un indicador y el alcance: ciudad o área de estudio. Los colores comparan zonas, no personas.', 'Choose an indicator and a scope: city or study area. Colors compare areas, not individual people.'],
  access: ['Elija el tipo de lugar y la velocidad de caminata. Para comparar rutas, marque un origen y un destino.', 'Choose a type of place and a walking speed. To compare routes, select a start and a destination.'],
  partners: ['Busque posibles aliados y registre el contacto. Un candidato solo es un recurso cuando confirma su participación.', 'Find potential partners and track outreach. A candidate becomes a resource only after confirming participation.'],
  sim: ['Agregue una propuesta al mapa y compárela con la situación actual. Los cambios son hipotéticos.', 'Add a proposed change to the map and compare it with the current situation. Changes are hypothetical.'],
  catalogue: ['Abra una fuente para consultar su fecha, cobertura y limitaciones.', 'Open a source to check its date, coverage, and limitations.'],
};

export function WorkspaceGuide({ ctx, workspace }: { ctx: Ctx; workspace: Workspace }) {
  const es = ctx.lang === 'es';
  const label = ctx.model?.meta.label[ctx.lang];
  return <div className="workspace-guide">
    <div className="coverage-label">{es ? 'Área de análisis' : 'Analysis area'}</div>
    <strong>{label ?? (es ? 'Cargando área…' : 'Loading area…')}</strong>
    <p>{es ? 'Elija un barrio abajo para cargar su análisis. Mover el mapa por sí solo no cambia el área.' : 'Choose a neighborhood below to load its analysis. Panning the map alone does not change it.'}</p>
    {ctx.areas && <label className="area-picker">{es ? 'Analizar barrio' : 'Analyze a neighborhood'}
      <select className="full" aria-label={es ? 'Analizar barrio' : 'Analyze a neighborhood'} value={ctx.areaId} onChange={e => ctx.setAreaId(e.target.value)}>
        {ctx.areas.areas.map(a => <option key={a.id} value={a.id}>{a.label[ctx.lang]}</option>)}
      </select>
      <small>{es ? `${ctx.areas.areas.filter(a => a.kind === 'barrio').length} barrios de Buenos Aires disponibles` : `${ctx.areas.areas.filter(a => a.kind === 'barrio').length} Buenos Aires neighborhoods available`}</small>
    </label>}
    {ctx.areas && <button className="city-overview" onClick={() => {
      const bounds = ctx.areas!.areas.filter(a => a.kind === 'barrio').map(a => a.bbox);
      if (bounds.length) ctx.map?.fitBounds([[Math.min(...bounds.map(b => b[0])), Math.min(...bounds.map(b => b[1]))], [Math.max(...bounds.map(b => b[2])), Math.max(...bounds.map(b => b[3]))]], { padding: 35, pitch: 0, bearing: 0 });
    }}>{es ? 'Ver toda Buenos Aires' : 'View all of Buenos Aires'}</button>}
    <details>
      <summary>{es ? '¿Qué funciona fuera de esta área?' : 'What works outside this area?'}</summary>
      <p>{es ? 'En Buenos Aires: explore barrios, refugios, instituciones y edificios donde haya datos; consulte el censo con alcance «Ciudad» en Vulnerabilidad.' : 'Across Buenos Aires: browse neighborhoods, refuges, institutions, and buildings where data is available; view census indicators using the city scope in Vulnerability.'}</p>
      <p>{es ? 'Las sombras, rutas con sombra y escenarios usan los datos del área cargada. La red de caminata cubre sus alrededores. Fuera de la grilla de sombras, la exposición es desconocida.' : 'Shadows, shaded routes, and scenarios use the loaded study-area data. The walking network covers its surroundings. Outside the shadow grid, exposure is unknown.'}</p>
      <p>{ctx.areas ? (es ? 'Hay análisis por barrio en toda Buenos Aires. Seleccione un área arriba o busque su nombre.' : 'Neighborhood analysis is available across Buenos Aires. Select an area above or search for its name.') : (es ? 'Esta versión solo incluye el paquete de Barrio 20. Para analizar otro barrio hay que preparar sus datos.' : 'This installation only includes the Barrio 20 analysis package. Another neighborhood needs its own prepared data.')}</p>
    </details>
    <div className="workspace-next"><strong>{es ? 'Cómo empezar' : 'Start here'}</strong><p>{STEPS[workspace][es ? 0 : 1]}</p></div>
  </div>;
}
