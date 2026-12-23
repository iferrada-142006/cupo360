# Contrato de la versión final (API + frontend)

Todas las rutas bajo `/api`. Cabeceras: `X-Perfil` (PERF-SEC | PERF-JEF) y `X-Sesion` (uuid; una copia de datos por visita; el cliente ya lo envía vía `api()`).
Errores: `{error, mensaje, ...}`; `mensaje` ya está en español claro para mostrarse tal cual. 409 = conflicto de negocio, 403 = perfil jefa intentó escribir.
Escritura solo con perfil secretaria. Los textos «frase», «motivo», «texto» ya vienen redactados para personas: **no los reescribas, muéstralos**.

## Citas / agenda (existentes + nuevos)
- `GET /agenda?fecha=AAAA-MM-DD&especialidad=&estado=&q=` → `{ahora,total,items:[cita]}`; cita incluye `acciones_ui:{principal:{accion,etiqueta}|null, secundaria:{accion,etiqueta}|null, tambien?}` con `accion ∈ confirmar|llego|atendida|cancelar|no_asistio|ver`; `riesgo:{marca,inasistencias,fechas,frase}`; `cupo:{id,estado,origen}` en canceladas liberadas; `motivo_cancelacion`.
- `GET /citas/{id}` (+eventos, reemplazos, `si_cancela_ahora`). `GET /citas/{id}/si-cancela` → `{libera_cupo, personas_pueden, primera, frase}` (frase = consecuencia real para el diálogo de cancelar).
- `POST /citas/{id}/transicion {estado, nota?, motivo?}`: `confirmada|atendida|no_asistio|cancelada`. Para cancelar enviar `motivo ∈ enfermedad|trabajo_estudio|transporte|ya_se_atendio|error_agenda|otro|no_lo_dijo`. Respuesta: `{libera_cupo, cupo_id, ...}`.
- `POST /citas/{id}/llegada` → «Llegó» en un clic (agendada → confirmada + llegó en una operación; solo el mismo día; repetir no duplica).
- `GET /agenda` no incluye profesionales: usar `GET /agendar/opciones` → `{especialidades:[{codigo,nombre}], tipos_consulta:[{codigo,valor}], profesionales:[{id,especialidad_codigo,especialidad,box,centro_id}], horario, slot_min}`.

## Agendar hora
- `GET /agendar/horas?especialidad=&desde=&hasta=&paciente_id=&limite=` → `{items:[{inicio,fin,profesional_id,box,texto}], espera:{n,primera}, horario}` (las primeras horas libres; excluye horas ya pasadas, ocupadas y cupos liberados).
- `POST /agendar {paciente_id, profesional_id, inicio, box?, tipo_consulta_codigo?, motivo_espera?}` → 201 `{id, inicio, resumen, espera_cerrada_id}`.
  Errores 409 con `mensaje` listo y `error` ∈ `conflicto_box|conflicto_profesional|conflicto_paciente|hora_pasada|sin_horario|cupo_liberado|hay_espera`; muchos traen `alternativa` (inicio sugerido). `hay_espera` trae `espera:{n,primera}`: la UI debe mostrar el aviso y permitir reintentar con `motivo_espera` (texto) para continuar. `cupo_liberado` trae `cupo_id` → llevar a `#/llamadas?cupo=ID`.
- `GET /buscar?q=` → `{resultados:[{tipo:'persona'|'cita', id}]}`; `GET /fichas/persona/{pid}` → `{paciente_id, riesgo:{marca,inasistencias,fechas,frase}, frase_historial, citas:[...], espera:[{id,especialidad,prioridad,desde_texto,estado,cita_asignada_id}], ofertas:[...]}`.

## Llamadas
- `GET /llamadas?dias=2` → `{ahora, contador, horas_por_llenar:[hora], por_confirmar:[grupo], por_confirmar_total_citas, por_confirmar_mas_dias, telefono}`.
  - `hora`: `{cupo_id, cita_origen_id, origen, estado(disponible|en_oferta|sin_sandidatos...), especialidad, titulo, cuando, plazo, inicio, box, profesional_id, persona (código a llamar), oferta_pendiente:{id,paciente_id}|null, por_que, siguientes:[{paciente_id,razon}], no_pueden:[{paciente_id,motivo}], personas_pueden, intentos:[{paciente_id,estado}], tipicas:{texto,suficiente}, sin_nadie?}`
  - `grupo` (una persona): `{paciente_id, marca_riesgo, texto_grupo|null, frase_historial|null, citas:[{cita_id, cuando, especialidad, estado, marca_riesgo, motivo, limite_texto, limite_util, ultimo_intento, intentos}]}`.
- Ofrecer: `POST /cupos/{id}/recuperacion` (crea la oferta a `persona`; devuelve `oferta_id`), luego `POST /ofertas/{oid}/respuesta {respuesta: acepta|rechaza|no_contesta}`. Aceptar crea la cita, cierra la espera y marca el cupo recuperado en una transacción; rechazar/no contestó genera de inmediato la oferta siguiente (`siguiente_paciente`) o deja el cupo `sin_candidatos`. Errores blandos vienen como 409 con `error` y `mensaje`.
- Confirmar: `POST /llamadas/confirmacion {cita_ids:[...], resultado: vendra|no_vendra|no_contesta, motivo?}` → `{citas:[{cita_id,estado,libera_cupo,cupo_id}], cupos_liberados:[id], ofrecer_ahora:{cupo_id,paciente_id}|null}`. `no_vendra` cancela (con `motivo`, por defecto no_lo_dijo) y, si libera, `ofrecer_ahora` dice a quién llamar.
- `GET /contadores` → `{llamadas}`. `GET /hoy/tareas` → `{items:[{orden,tipo:ofrecer|confirmar|registrar, texto, plazo, boton, ruta, paciente_id, cupo_id?, cita_id?, razon:{...}}], total}` (máx. 3, ya ordenadas por plazo; `ruta` es un hash listo para `location.hash`).

## Qué esperar / Resumen
- `GET /que-esperar/dia?fecha=` → `{frase, citas, sin_confirmar, rango:{min,max}, seguridad, como_lo_sabemos:[3 líneas], base}`. `GET /que-esperar/tendencia` → `{frase, antes, ahora, p_fisher, nota_tecnica}`.
- `GET /resumen?alcance=semana|hoy|todo` → `{periodo:{etiqueta,desde,hasta}, frase, cifras:{liberadas|recuperadas|perdidas|por_ofrecer:{n,casos:[{tipo,cupo_id?,cita_id,especialidad,inicio,detalle}], texto?, nota?}}, causas:{inasistencias,cancelaciones_tardias,vencidas_sin_respuesta,sin_nadie,motivos_cancelacion:[{etiqueta,n}]}, cambio:{por_mes:[{mes,etiqueta,tasa,ausencias,resultados,incompleto}], frase, antes, ahora, p_fisher, nota_tecnica}, donde_actuar:[{texto,...}], pocos_casos}`.
- `GET /resumen/ofertas?cupo_id=&paciente_id=&respuesta=&desde=&hasta=&limit=&offset=` y `GET /resumen/ofertas.csv` (descarga). `GET /resumen/que-pasaria?de10=0..10`.
- Ficha técnica (jerga permitida solo ahí): `/lab/descriptivo`, `/lab/bayes`, `/lab/validacion`, `/lab/simulacion`, `/panel`, `/calidad-datos`, `/que-esperar/tendencia`.

## Rutas del frontend (hash)
`#/hoy?dia=AAAA-MM-DD&cita=CIT-ID` · `#/llamadas?cupo=ID&persona=PAC-###` · `#/espera?...` · `#/resumen?alcance=` · `#/ficha-tecnica` · `#/ayuda`. Rutas antiguas redirigen (agenda→hoy, recuperacion/recordatorios→llamadas, panel/historial→resumen, lab→ficha-tecnica).
Paneles transversales (cualquier pantalla): `?agendar=1&ap=PAC&ae=ESP&apr=PROF&ab=BOX&ai=INICIO` (panel Agendar hora) y `?ficha=PAC-###|CIT-####` (ficha). Usa `lib/nav.ts`: `go, setParams, abrirAgendar({...}), abrirFicha(cod)`.
