import type { AuditControl } from '../types';

export type QAnswer = 'yes' | 'partial' | 'no' | 'na';

export interface SimpleQuestionDef {
  id: string;
  topic: string;
  question: string;
  example: string;
}

/**
 * Plain-Spanish everyday questions mapped to every control code in ENS, ISO 27001, RGPD and NIS2.
 * Each technical control is split into 2–3 easy, concrete questions anyone in a company can answer.
 */
export const SIMPLE_QUESTIONS_BY_CONTROL: Record<string, SimpleQuestionDef[]> = {
  // ======================= ENS (10 controles -> 26 preguntas) =======================
  'org.1': [
    {
      id: 'org1_doc',
      topic: 'Normas internas',
      question: '¿Tenéis un documento escrito con las reglas básicas de seguridad de la empresa aprobado por dirección?',
      example: 'Ej.: un PDF firmado por gerencia explicando cómo proteger equipos, contraseñas y datos.',
    },
    {
      id: 'org1_share',
      topic: 'Normas internas',
      question: '¿Todo el equipo conoce esas reglas y se revisan al menos una vez al año?',
      example: 'Ej.: se entrega al entrar en la empresa o está publicado en la intranet.',
    },
  ],
  'org.2': [
    {
      id: 'org2_owners',
      topic: 'Responsables',
      question: '¿Está claro por escrito quién es la persona responsable de la ciberseguridad y quién gestiona los sistemas?',
      example: 'Ej.: hay una persona o proveedor designado al que avisar si algo falla.',
    },
    {
      id: 'org2_rules',
      topic: 'Responsables',
      question: '¿Los empleados saben qué pueden y qué no pueden hacer con los ordenadores y el correo de la empresa?',
      example: 'Ej.: no instalar programas sin permiso, no usar USB desconocidos ni reenviar datos al correo personal.',
    },
  ],
  'op.pl.1': [
    {
      id: 'oppl1_list',
      topic: 'Prevención de riesgos',
      question: '¿Tenéis identificados cuáles son los datos y sistemas más importantes que no pueden pararse ni filtrarse?',
      example: 'Ej.: facturación, base de datos de clientes, correo o servidor principal.',
    },
    {
      id: 'oppl1_review',
      topic: 'Prevención de riesgos',
      question: '¿Revisáis al menos una vez al año qué fallos o ataques podrían afectaros y cómo reducirlos?',
      example: 'Ej.: un documento sencillo con los principales riesgos (robo, ransomware, fallo de disco) y medidas.',
    },
  ],
  'op.acc.1': [
    {
      id: 'opacc1_unique',
      topic: 'Usuarios y contraseñas',
      question: '¿Cada persona entra con su propio usuario y contraseña, sin compartir cuentas entre compañeros?',
      example: 'Ej.: nadie comparte un usuario genérico tipo «recepcion» o «admin» para el día a día.',
    },
    {
      id: 'opacc1_mfa',
      topic: 'Usuarios y contraseñas',
      question: '¿Se pide un código extra en el móvil (doble factor / 2FA) para entrar al correo, VPN o paneles de administrador?',
      example: 'Ej.: Google Authenticator, Microsoft Authenticator o SMS al iniciar sesión.',
    },
    {
      id: 'opacc1_offboard',
      topic: 'Usuarios y contraseñas',
      question: '¿Cuando alguien deja la empresa o cambia de puesto, se le bloquea el acceso ese mismo día?',
      example: 'Ej.: se desactiva su correo, acceso a carpetas compartidas y aplicaciones.',
    },
  ],
  'op.exp.8': [
    {
      id: 'opexp8_logs',
      topic: 'Registros de actividad',
      question: '¿Vuestros sistemas guardan un registro automático de quién entra, qué cambia y si hay intentos fallidos?',
      example: 'Ej.: registros de inicio de sesión en Microsoft 365, Google Workspace, servidores o firewall.',
    },
    {
      id: 'opexp8_protect',
      topic: 'Registros de actividad',
      question: '¿Esos registros se conservan durante varios meses y están protegidos para que nadie pueda borrarlos?',
      example: 'Ej.: solo el administrador puede consultarlos y la hora de los equipos está sincronizada.',
    },
  ],
  'op.exp.10': [
    {
      id: 'opexp10_plan',
      topic: 'Ante un ataque',
      question: '¿Tenéis claro paso a paso qué hacer y a quién avisar si entra un virus, phishing o robo de datos?',
      example: 'Ej.: desconectar el equipo de la red, avisar a soporte/IT y cambiar contraseñas.',
    },
    {
      id: 'opexp10_log',
      topic: 'Ante un ataque',
      question: '¿Anotáis los incidentes de seguridad que ocurren y sabéis cómo avisar al INCIBE o CCN-CERT si es grave?',
      example: 'Ej.: existe un registro de incidencias y contacto con vuestro soporte técnico o CERT.',
    },
  ],
  'op.cont.2': [
    {
      id: 'opcont2_auto',
      topic: 'Copias de seguridad',
      question: '¿Se hacen copias de seguridad automáticas y frecuentes de toda la información importante?',
      example: 'Ej.: copias diarias en la nube o en un servidor dedicado.',
    },
    {
      id: 'opcont2_offline',
      topic: 'Copias de seguridad',
      question: '¿Al menos una copia está cifrada y aislada en otro lugar para que un virus (ransomware) no pueda borrarla?',
      example: 'Ej.: copia en la nube inmutable o disco desconectado fuera de la oficina.',
    },
    {
      id: 'opcont2_test',
      topic: 'Copias de seguridad',
      question: '¿Habéis probado en los últimos meses a recuperar archivos desde esas copias para comprobar que funcionan de verdad?',
      example: 'Ej.: prueba real de restauración de una carpeta o base de datos con fecha anotada.',
    },
  ],
  'mp.if.1': [
    {
      id: 'mpif1_lock',
      topic: 'Seguridad física',
      question: '¿Los servidores, routers principales o armarios de red están en un cuarto o armario bajo llave?',
      example: 'Ej.: no están a la vista en una zona de paso donde cualquiera pueda enchufar un cable o USB.',
    },
    {
      id: 'mpif1_power',
      topic: 'Seguridad física',
      question: '¿La oficina o sala técnica tiene protección básica frente a cortes de luz (SAI), calor y control de visitas?',
      example: 'Ej.: batería SAI en el servidor/router, extintor revisado y visitas siempre acompañadas.',
    },
  ],
  'mp.com.2': [
    {
      id: 'mpcom2_tls',
      topic: 'Red y Wi-Fi',
      question: '¿Todas vuestras webs, aplicaciones y accesos remotos usan conexión cifrada segura (HTTPS / VPN)?',
      example: 'Ej.: candado HTTPS válido en la web y VPN obligatoria para teletrabajar con servidores internos.',
    },
    {
      id: 'mpcom2_wifi',
      topic: 'Red y Wi-Fi',
      question: '¿La red Wi-Fi de invitados está separada de la red interna de trabajo y protegida por cortafuegos (firewall)?',
      example: 'Ej.: clientes o visitas no pueden ver los ordenadores ni impresoras internas de la empresa.',
    },
  ],
  'mp.info.3': [
    {
      id: 'mpinfo3_laptops',
      topic: 'Cifrado de equipos',
      question: '¿Los portátiles y teléfonos de empresa tienen el disco cifrado para que nadie lea los archivos si se pierden o los roban?',
      example: 'Ej.: BitLocker activado en Windows, FileVault en Mac y PIN/biometría en móviles.',
    },
    {
      id: 'mpinfo3_servers',
      topic: 'Cifrado de equipos',
      question: '¿Las bases de datos, copias de seguridad y documentos confidenciales se guardan cifrados?',
      example: 'Ej.: almacenamiento en nube con cifrado activo y discos/backups cifrados.',
    },
  ],

  // ======================= ISO 27001 (10 controles -> 25 preguntas) =======================
  'A.5.1': [
    {
      id: 'a51_policy',
      topic: 'Política de seguridad',
      question: '¿Existe una política de seguridad formalmente aprobada por la dirección de la empresa?',
      example: 'Ej.: documento con fecha, versión y firma del gerente o comité.',
    },
    {
      id: 'a51_ack',
      topic: 'Política de seguridad',
      question: '¿Los empleados han recibido esa política y queda constancia de que la conocen?',
      example: 'Ej.: envío por correo con acuse de lectura o firma al incorporarse.',
    },
  ],
  'A.5.9': [
    {
      id: 'a59_hw',
      topic: 'Inventario de equipos',
      question: '¿Tenéis una lista actualizada de todos los ordenadores, servidores, móviles y programas que usa la empresa?',
      example: 'Ej.: un Excel o herramienta IT donde consta qué equipo tiene cada empleado.',
    },
    {
      id: 'a59_owner',
      topic: 'Inventario de equipos',
      question: '¿Cada equipo o sistema importante tiene asignado un responsable y se actualiza cuando hay altas o bajas?',
      example: 'Ej.: sabéis quién tiene cada portátil y cuándo se devuelve si alguien se marcha.',
    },
  ],
  'A.5.19': [
    {
      id: 'a519_list',
      topic: 'Proveedores externos',
      question: '¿Tenéis identificados a todos los proveedores externos que acceden a vuestros sistemas o guardan datos?',
      example: 'Ej.: hosting, programa de facturación, correo en la nube, soporte informático.',
    },
    {
      id: 'a519_clauses',
      topic: 'Proveedores externos',
      question: '¿Los contratos con esos proveedores incluyen obligaciones claras de confidencialidad y seguridad?',
      example: 'Ej.: cláusulas de seguridad, certificaciones del proveedor o revisión anual.',
    },
  ],
  'A.5.24': [
    {
      id: 'a524_steps',
      topic: 'Respuesta a incidentes',
      question: '¿El equipo sabe exactamente a quién avisar de inmediato si detecta un correo sospechoso, virus o pérdida de portátil?',
      example: 'Ej.: un canal claro (correo/teléfono de soporte) y guía rápida de actuación.',
    },
    {
      id: 'a524_lessons',
      topic: 'Respuesta a incidentes',
      question: '¿Cuando ocurre un problema de seguridad, se documenta lo sucedido y se toman medidas para que no se repita?',
      example: 'Ej.: hoja de incidentes y mejora posterior (bloquear remitente, reforzar contraseña, etc.).',
    },
  ],
  'A.6.3': [
    {
      id: 'a63_training',
      topic: 'Formación del equipo',
      question: '¿Los empleados reciben formación básica al menos una vez al año sobre ciberseguridad y protección de datos?',
      example: 'Ej.: charla anual, curso online corto o píldoras sobre contraseñas seguras.',
    },
    {
      id: 'a63_phishing',
      topic: 'Formación del equipo',
      question: '¿El personal sabe reconocer correos falsos (phishing), facturas fraudulentas y enlaces peligrosos?',
      example: 'Ej.: campañas de concienciación o simulacros de phishing.',
    },
  ],
  'A.7.1': [
    {
      id: 'a71_access',
      topic: 'Control de oficinas',
      question: '¿El acceso a la oficina y zonas con información sensible está controlado con llave, tarjeta o recepción?',
      example: 'Ej.: nadie ajeno puede entrar libremente a despachos o salas de archivo.',
    },
    {
      id: 'a71_clean',
      topic: 'Control de oficinas',
      question: '¿Se bloquean las pantallas al levantarse y se guardan bajo llave los papeles con datos confidenciales?',
      example: 'Ej.: bloqueo automático a los pocos minutos y mesas limpias al terminar la jornada.',
    },
  ],
  'A.8.5': [
    {
      id: 'a85_strong',
      topic: 'Acceso seguro',
      question: '¿Se exigen contraseñas fuertes (largas y únicas) y bloqueo automático tras varios intentos fallidos?',
      example: 'Ej.: mínimo 10–12 caracteres, sin usar la misma contraseña en varios sitios.',
    },
    {
      id: 'a85_mfa',
      topic: 'Acceso seguro',
      question: '¿Está activada la verificación en dos pasos (2FA) en el correo, nube y cuentas con permisos de administrador?',
      example: 'Ej.: código de app autenticadora obligatorio al iniciar sesión.',
    },
    {
      id: 'a85_minpriv',
      topic: 'Acceso seguro',
      question: '¿Cada persona tiene acceso solo a las carpetas y programas que necesita para su trabajo?',
      example: 'Ej.: un empleado comercial no tiene permisos de administrador ni ve nóminas de RRHH.',
    },
  ],
  'A.8.8': [
    {
      id: 'a88_updates',
      topic: 'Actualizaciones y antivirus',
      question: '¿Los ordenadores, móviles, servidores y programas se actualizan con regularidad cuando salen parches de seguridad?',
      example: 'Ej.: actualizaciones automáticas de Windows/macOS, navegadores y software crítico.',
    },
    {
      id: 'a88_antivirus',
      topic: 'Actualizaciones y antivirus',
      question: '¿Todos los equipos tienen antivirus/EDR activo y se revisan periódicamente posibles fallos de seguridad?',
      example: 'Ej.: Windows Defender / EDR gestionado y revisiones periódicas de vulnerabilidades.',
    },
  ],
  'A.8.13': [
    {
      id: 'a813_schedule',
      topic: 'Copias de seguridad',
      question: '¿Hay copias de seguridad automáticas de los archivos de trabajo, servidores y correo?',
      example: 'Ej.: copias diarias o semanales configuradas sin depender de hacerlo a mano.',
    },
    {
      id: 'a813_restore',
      topic: 'Copias de seguridad',
      question: '¿Las copias están protegidas fuera del equipo original y se prueba periódicamente que se pueden restaurar?',
      example: 'Ej.: copia en la nube separada y prueba de recuperación confirmada.',
    },
  ],
  'A.8.25': [
    {
      id: 'a825_dev',
      topic: 'Desarrollo y cambios web/app',
      question: '¿Si desarrolláis software o web propia, se prueban los cambios en un entorno separado antes de subirlos a producción?',
      example: 'Ej.: si no desarrolláis software propio, podéis marcar «No aplica».',
    },
    {
      id: 'a825_review',
      topic: 'Desarrollo y cambios web/app',
      question: '¿Se revisa el código y las librerías usadas para evitar fallos de seguridad y nunca se suben contraseñas al código?',
      example: 'Ej.: revisión por otro compañero (PR) y escaneo de dependencias.',
    },
  ],

  // ======================= RGPD (8 controles -> 20 preguntas) =======================
  'RGPD-05': [
    {
      id: 'rgpd05_min',
      topic: 'Recogida de datos',
      question: '¿En vuestros formularios y contratos pedís solo los datos personales realmente necesarios e informáis para qué se usan?',
      example: 'Ej.: texto legal claro bajo el formulario de contacto, presupuestos o altas de clientes.',
    },
    {
      id: 'rgpd05_delete',
      topic: 'Recogida de datos',
      question: '¿Borráis o bloqueáis los datos antiguos cuando ya no son necesarios ni exige la ley guardarlos?',
      example: 'Ej.: currículums antiguos o contactos inactivos que se eliminan pasado el plazo.',
    },
  ],
  'RGPD-12': [
    {
      id: 'rgpd12_channel',
      topic: 'Derechos de clientes y empleados',
      question: '¿Vuestra política de privacidad indica claramente un correo o canal donde cualquiera puede pedir ver o borrar sus datos?',
      example: 'Ej.: dirección tipo privacidad@tuempresa.com publicada en la web.',
    },
    {
      id: 'rgpd12_sla',
      topic: 'Derechos de clientes y empleados',
      question: '¿Sabéis cómo atender y responder esas solicitudes en menos de 1 mes?',
      example: 'Ej.: procedimiento interno para verificar identidad y responder a tiempo.',
    },
  ],
  'RGPD-28': [
    {
      id: 'rgpd28_dpa',
      topic: 'Proveedores con datos',
      question: '¿Tenéis firmado un contrato de confidencialidad y protección de datos (DPA) con gestoría, hosting, CRM o soporte IT?',
      example: 'Ej.: anexo RGPD firmado con la asesoría laboral/fiscal y condiciones aceptadas de proveedores cloud.',
    },
    {
      id: 'rgpd28_list',
      topic: 'Proveedores con datos',
      question: '¿Comprobáis que esos proveedores ofrecen garantías adecuadas (especialmente si guardan datos fuera de Europa)?',
      example: 'Ej.: preferencia por servidores en la UE o cláusulas legales estándar.',
    },
  ],
  'RGPD-30': [
    {
      id: 'rgpd30_rat',
      topic: 'Registro de tratamientos',
      question: '¿Tenéis un listado actualizado de todos los tipos de datos personales que trata la empresa (clientes, empleados, web, cámaras)?',
      example: 'Ej.: documento llamado RAT (Registro de Actividades de Tratamiento) guardado y revisado.',
    },
    {
      id: 'rgpd30_detail',
      topic: 'Registro de tratamientos',
      question: '¿Ese listado indica para qué se usa cada grupo de datos, quién tiene acceso y cuánto tiempo se conservan?',
      example: 'Ej.: tabla sencilla diferenciando clientes, nóminas, videovigilancia y marketing.',
    },
  ],
  'RGPD-32': [
    {
      id: 'rgpd32_access',
      topic: 'Protección de datos personales',
      question: '¿Los datos personales (clientes, nóminas, DNI, salud) están protegidos con contraseña personal y acceso limitado?',
      example: 'Ej.: no están en carpetas abiertas a toda la oficina ni en archivos sin proteger.',
    },
    {
      id: 'rgpd32_crypto',
      topic: 'Protección de datos personales',
      question: '¿Se protege esa información cuando se envía por correo o se guarda en copias de seguridad y portátiles?',
      example: 'Ej.: envío cifrado/con clave de documentos sensibles, disco cifrado y copias seguras.',
    },
  ],
  'RGPD-33': [
    {
      id: 'rgpd33_protocol',
      topic: 'Fugas o brechas de datos',
      question: '¿Tenéis claro qué hacer si se filtra información personal, se envía un correo a quien no toca o roban un portátil con datos?',
      example: 'Ej.: protocolo rápido para contener el error y valorar si afecta a personas.',
    },
    {
      id: 'rgpd33_72h',
      topic: 'Fugas o brechas de datos',
      question: '¿Sabéis que si la fuga supone riesgo hay que avisar a la AEPD en menos de 72 horas y llevar un registro interno?',
      example: 'Ej.: plantilla o contacto con asesor legal/DPO para notificar en plazo.',
    },
  ],
  'RGPD-35': [
    {
      id: 'rgpd35_check',
      topic: 'Tratamientos de alto riesgo',
      question: '¿Habéis revisado si tratáis datos especialmente delicados (salud, menores, biometría, seguimiento masivo)?',
      example: 'Ej.: si no tratáis datos sensibles a gran escala, basta tener anotado que no os aplica.',
    },
    {
      id: 'rgpd35_dpia',
      topic: 'Tratamientos de alto riesgo',
      question: '¿En caso afirmativo, se ha hecho una evaluación previa de riesgos (EIPD) antes de poner en marcha el sistema?',
      example: 'Ej.: informe de impacto firmado antes de usar huella dactilar, IA con datos sensibles o perfilado.',
    },
  ],
  'RGPD-37': [
    {
      id: 'rgpd37_need',
      topic: 'Delegado de Protección de Datos',
      question: '¿Habéis comprobado si vuestro sector está obligado por ley a tener un Delegado de Protección de Datos (DPD/DPO)?',
      example: 'Ej.: obligatorio en clínicas, colegios, seguridad privada, entidades públicas o gran volumen de datos.',
    },
    {
      id: 'rgpd37_aepd',
      topic: 'Delegado de Protección de Datos',
      question: '¿Si tenéis DPD (obligatorio o voluntario), está nombrado formalmente y comunicado a la AEPD?',
      example: 'Ej.: justificante de inscripción en la sede de la AEPD (o nota de exención si no es obligatorio).',
    },
  ],

  // ======================= NIS2 (8 controles -> 20 preguntas) =======================
  'NIS2-20': [
    {
      id: 'nis20_board',
      topic: 'Dirección y compromiso',
      question: '¿La dirección de la empresa aprueba las medidas de ciberseguridad y revisa su cumplimiento periódicamente?',
      example: 'Ej.: acta de reunión anual donde gerencia revisa incidentes, riesgos y presupuesto.',
    },
    {
      id: 'nis20_train',
      topic: 'Dirección y compromiso',
      question: '¿Los directivos reciben formación periódica para entender los riesgos de ciberseguridad de la empresa?',
      example: 'Ej.: sesión anual para dirección sobre ransomware, fraude del CEO y normativa.',
    },
  ],
  'NIS2-21a': [
    {
      id: 'nis21a_risk',
      topic: 'Análisis de riesgos',
      question: '¿Tenéis un mapa actualizado de riesgos que cubra tanto los ordenadores/red de oficina como los equipos críticos?',
      example: 'Ej.: valoración de amenazas y plan de acción con fechas y responsables.',
    },
    {
      id: 'nis21a_track',
      topic: 'Análisis de riesgos',
      question: '¿Se hace seguimiento real de las mejoras pendientes cuando se detecta un riesgo alto?',
      example: 'Ej.: revisión trimestral o semestral de tareas de seguridad.',
    },
  ],
  'NIS2-21b': [
    {
      id: 'nis21b_detect',
      topic: 'Gestión de incidentes',
      question: '¿Tenéis un procedimiento para detectar rápido un incidente grave y contenerlo antes de que se propague?',
      example: 'Ej.: alertas de antivirus/correo y guía rápida de aislamiento.',
    },
    {
      id: 'nis21b_notify',
      topic: 'Gestión de incidentes',
      question: '¿Está previsto cómo enviar una alerta temprana en 24 horas y un informe en 72 horas a las autoridades si hay un ataque grave?',
      example: 'Ej.: contactos preparados de INCIBE-CERT / CSIRT y responsable designado.',
    },
  ],
  'NIS2-21c': [
    {
      id: 'nis21c_backup',
      topic: 'Continuidad del negocio',
      question: '¿Tenéis copias de seguridad aisladas y un plan para seguir trabajando si cae vuestro servidor o internet?',
      example: 'Ej.: plan de recuperación ante desastres (DRP) y backups probados.',
    },
    {
      id: 'nis21c_crisis',
      topic: 'Continuidad del negocio',
      question: '¿Sabéis en cuánto tiempo máximo podríais recuperar la actividad y quién coordina una crisis?',
      example: 'Ej.: teléfonos de emergencia fuera del correo corporativo por si el correo cae.',
    },
  ],
  'NIS2-21d': [
    {
      id: 'nis21d_vendors',
      topic: 'Seguridad de proveedores',
      question: '¿Comprobáis el nivel de seguridad de vuestros proveedores críticos antes de darles acceso o contratarlos?',
      example: 'Ej.: revisar si tienen ISO 27001/ENS, buenas prácticas o cuestionario de seguridad.',
    },
    {
      id: 'nis21d_contract',
      topic: 'Seguridad de proveedores',
      question: '¿Los contratos con proveedores tecnológicos obligan a avisaros rápidamente si sufren un ataque que os afecte?',
      example: 'Ej.: cláusula de notificación de incidentes en contratos de mantenimiento o cloud.',
    },
  ],
  'NIS2-21e': [
    {
      id: 'nis21e_patch',
      topic: 'Fallos y actualizaciones',
      question: '¿Cuando sale un fallo crítico de seguridad en vuestro software, web o firewall, se corrige en pocos días?',
      example: 'Ej.: política de parcheo rápido para vulnerabilidades graves.',
    },
    {
      id: 'nis21e_tests',
      topic: 'Fallos y actualizaciones',
      question: '¿Se revisa la seguridad al contratar nuevas herramientas y existe un canal para reportar fallos?',
      example: 'Ej.: comprobación previa antes de comprar software y correo de contacto de seguridad.',
    },
  ],
  'NIS2-21h': [
    {
      id: 'nis21h_crypto',
      topic: 'Cifrado y doble factor',
      question: '¿Usáis cifrado en comunicaciones (HTTPS/VPN) y en equipos/backups donde hay datos importantes?',
      example: 'Ej.: discos cifrados y tráfico cifrado en todos los servicios.',
    },
    {
      id: 'nis21h_mfa',
      topic: 'Cifrado y doble factor',
      question: '¿Todos los accesos importantes usan verificación en dos pasos (2FA) y tenéis un canal alternativo seguro en caso de emergencia?',
      example: 'Ej.: 2FA obligatorio en correo/cloud y grupo seguro alternativo si cae el servidor.',
    },
  ],
  'NIS2-21g': [
    {
      id: 'nis21g_hygiene',
      topic: 'Higiene diaria',
      question: '¿Mantenéis buenas prácticas básicas en todos los equipos (sin cuentas de admin para uso diario, software limpio y actualizado)?',
      example: 'Ej.: cada empleado trabaja con usuario estándar y no puede instalar programas al azar.',
    },
    {
      id: 'nis21g_people',
      topic: 'Higiene diaria',
      question: '¿Se forma al personal periódicamente en buenas prácticas básicas de ciberseguridad?',
      example: 'Ej.: recordatorios sobre phishing, contraseñas y bloqueo de pantallas.',
    },
  ],
};

/**
 * Return plain-Spanish micro-questions for a given audit control.
 * Falls back cleanly if a custom/new control is ever added to the database.
 */
export function getSimpleQuestionsForControl(ctrl: AuditControl): SimpleQuestionDef[] {
  const mapped = SIMPLE_QUESTIONS_BY_CONTROL[ctrl.code];
  if (mapped && mapped.length > 0) return mapped;
  return [
    {
      id: `${ctrl.code}_q1`,
      topic: ctrl.domain || 'Seguridad',
      question: `¿Aplicáis en el día a día medidas para «${ctrl.title}»?`,
      example: ctrl.description || ctrl.guidance,
    },
    {
      id: `${ctrl.code}_q2`,
      topic: ctrl.domain || 'Seguridad',
      question: `¿Podéis demostrarlo con algún documento, captura o registro si os lo piden en una revisión?`,
      example: `Ej.: ${ctrl.expected_evidence}`,
    },
  ];
}

/**
 * Combine multiple simple sub-question answers into the single compliance answer expected by the backend.
 */
export function aggregateControlAnswers(subAnswers: (QAnswer | '')[]): QAnswer | '' {
  const answered = subAnswers.filter((a): a is QAnswer => a !== '');
  if (answered.length === 0) return '';
  if (answered.every((a) => a === 'na')) return 'na';
  const applicable = answered.filter((a) => a !== 'na');
  if (applicable.length === 0) return 'na';
  if (applicable.every((a) => a === 'yes')) return 'yes';
  if (applicable.every((a) => a === 'no')) return 'no';
  return 'partial';
}

const AUTO_NOTE_MARKER = '[Resumen Test Rápido]';

/**
 * Strip previous auto-generated summary from a control's field_notes so re-saving stays clean.
 */
export function extractCustomControlNote(existingNotes: string): string {
  if (!existingNotes) return '';
  const idx = existingNotes.indexOf(AUTO_NOTE_MARKER);
  if (idx === -1) return existingNotes.trim();
  return existingNotes.slice(0, idx).trim();
}

/**
 * Compose clean notes combining optional user note + concise summary of pending/failed everyday questions.
 */
export function buildControlNotes(
  questions: SimpleQuestionDef[],
  answersById: Record<string, QAnswer | ''>,
  customNote: string
): string {
  const cleanCustom = customNote.trim();
  const issues: string[] = [];
  let yesCount = 0;
  let answeredCount = 0;

  for (const q of questions) {
    const ans = answersById[q.id];
    if (!ans) continue;
    answeredCount += 1;
    if (ans === 'yes') yesCount += 1;
    else if (ans === 'no') issues.push(`No: ${q.question}`);
    else if (ans === 'partial') issues.push(`A medias: ${q.question}`);
  }

  if (answeredCount === 0) return cleanCustom;

  const summaryLine =
    issues.length > 0
      ? `${AUTO_NOTE_MARKER} ${yesCount}/${answeredCount} puntos OK. Pendiente -> ${issues.join(' | ')}`
      : `${AUTO_NOTE_MARKER} ${yesCount}/${answeredCount} comprobaciones confirmadas.`;

  return cleanCustom ? `${cleanCustom}\n${summaryLine}` : summaryLine;
}
