class SimpleQuestionDef {
  final String id;
  final String topic;
  final String question;
  final String example;

  const SimpleQuestionDef({
    required this.id,
    required this.topic,
    required this.question,
    required this.example,
  });
}

/// Plain-Spanish everyday questions matching all 36 controls in ENS, ISO 27001, RGPD and NIS2.
const Map<String, List<SimpleQuestionDef>> simpleQuestionsByControl = {
  // ======================= ENS =======================
  'org.1': [
    SimpleQuestionDef(
      id: 'org1_doc',
      topic: 'Normas internas',
      question: '¿Tenéis un documento escrito con las reglas básicas de seguridad de la empresa aprobado por dirección?',
      example: 'Ej.: un PDF firmado por gerencia explicando cómo proteger equipos, contraseñas y datos.',
    ),
    SimpleQuestionDef(
      id: 'org1_share',
      topic: 'Normas internas',
      question: '¿Todo el equipo conoce esas reglas y se revisan al menos una vez al año?',
      example: 'Ej.: se entrega al entrar en la empresa o está publicado en la intranet.',
    ),
  ],
  'org.2': [
    SimpleQuestionDef(
      id: 'org2_owners',
      topic: 'Responsables',
      question: '¿Está claro por escrito quién es la persona responsable de la ciberseguridad y quién gestiona los sistemas?',
      example: 'Ej.: hay una persona o proveedor designado al que avisar si algo falla.',
    ),
    SimpleQuestionDef(
      id: 'org2_rules',
      topic: 'Responsables',
      question: '¿Los empleados saben qué pueden y qué no pueden hacer con los ordenadores y el correo de la empresa?',
      example: 'Ej.: no instalar programas sin permiso, no usar USB desconocidos ni reenviar datos al correo personal.',
    ),
  ],
  'op.pl.1': [
    SimpleQuestionDef(
      id: 'oppl1_list',
      topic: 'Prevención de riesgos',
      question: '¿Tenéis identificados cuáles son los datos y sistemas más importantes que no pueden pararse ni filtrarse?',
      example: 'Ej.: facturación, base de datos de clientes, correo o servidor principal.',
    ),
    SimpleQuestionDef(
      id: 'oppl1_review',
      topic: 'Prevención de riesgos',
      question: '¿Revisáis al menos una vez al año qué fallos o ataques podrían afectaros y cómo reducirlos?',
      example: 'Ej.: un documento sencillo con los principales riesgos y medidas.',
    ),
  ],
  'op.acc.1': [
    SimpleQuestionDef(
      id: 'opacc1_unique',
      topic: 'Usuarios y contraseñas',
      question: '¿Cada persona entra con su propio usuario y contraseña, sin compartir cuentas entre compañeros?',
      example: 'Ej.: nadie comparte un usuario genérico tipo «recepcion» o «admin».',
    ),
    SimpleQuestionDef(
      id: 'opacc1_mfa',
      topic: 'Usuarios y contraseñas',
      question: '¿Se pide un código extra en el móvil (2FA) para entrar al correo, VPN o paneles de administrador?',
      example: 'Ej.: Google Authenticator, Microsoft Authenticator o SMS al iniciar sesión.',
    ),
    SimpleQuestionDef(
      id: 'opacc1_offboard',
      topic: 'Usuarios y contraseñas',
      question: '¿Cuando alguien deja la empresa o cambia de puesto, se le bloquea el acceso ese mismo día?',
      example: 'Ej.: se desactiva su correo, acceso a carpetas compartidas y aplicaciones.',
    ),
  ],
  'op.exp.8': [
    SimpleQuestionDef(
      id: 'opexp8_logs',
      topic: 'Registros de actividad',
      question: '¿Vuestros sistemas guardan un registro automático de quién entra, qué cambia y si hay intentos fallidos?',
      example: 'Ej.: registros en Microsoft 365, Google Workspace, servidores o firewall.',
    ),
    SimpleQuestionDef(
      id: 'opexp8_protect',
      topic: 'Registros de actividad',
      question: '¿Esos registros se conservan varios meses y están protegidos para que nadie pueda borrarlos?',
      example: 'Ej.: solo el administrador puede consultarlos y la hora está sincronizada.',
    ),
  ],
  'op.exp.10': [
    SimpleQuestionDef(
      id: 'opexp10_plan',
      topic: 'Ante un ataque',
      question: '¿Tenéis claro paso a paso qué hacer y a quién avisar si entra un virus, phishing o robo de datos?',
      example: 'Ej.: desconectar el equipo, avisar a soporte/IT y cambiar contraseñas.',
    ),
    SimpleQuestionDef(
      id: 'opexp10_log',
      topic: 'Ante un ataque',
      question: '¿Anotáis los incidentes de seguridad y sabéis cómo avisar al INCIBE o CCN-CERT si es grave?',
      example: 'Ej.: existe un registro de incidencias y contacto con soporte o CERT.',
    ),
  ],
  'op.cont.2': [
    SimpleQuestionDef(
      id: 'opcont2_auto',
      topic: 'Copias de seguridad',
      question: '¿Se hacen copias de seguridad automáticas y frecuentes de toda la información importante?',
      example: 'Ej.: copias diarias en la nube o en un servidor dedicado.',
    ),
    SimpleQuestionDef(
      id: 'opcont2_offline',
      topic: 'Copias de seguridad',
      question: '¿Al menos una copia está cifrada y aislada en otro lugar para que un virus no pueda borrarla?',
      example: 'Ej.: copia en la nube inmutable o disco desconectado fuera de la oficina.',
    ),
    SimpleQuestionDef(
      id: 'opcont2_test',
      topic: 'Copias de seguridad',
      question: '¿Habéis probado en los últimos meses a recuperar archivos desde esas copias para confirmar que funcionan?',
      example: 'Ej.: prueba real de restauración de una carpeta o base de datos con fecha anotada.',
    ),
  ],
  'mp.if.1': [
    SimpleQuestionDef(
      id: 'mpif1_lock',
      topic: 'Seguridad física',
      question: '¿Los servidores, routers principales o armarios de red están en un cuarto o armario bajo llave?',
      example: 'Ej.: no están en una zona de paso donde cualquiera pueda enchufar un cable o USB.',
    ),
    SimpleQuestionDef(
      id: 'mpif1_power',
      topic: 'Seguridad física',
      question: '¿La sala técnica tiene protección básica frente a cortes de luz (SAI), calor y control de visitas?',
      example: 'Ej.: batería SAI en el servidor/router, extintor revisado y visitas acompañadas.',
    ),
  ],
  'mp.com.2': [
    SimpleQuestionDef(
      id: 'mpcom2_tls',
      topic: 'Red y Wi-Fi',
      question: '¿Todas vuestras webs, aplicaciones y accesos remotos usan conexión cifrada segura (HTTPS / VPN)?',
      example: 'Ej.: candado HTTPS válido en la web y VPN obligatoria para teletrabajar.',
    ),
    SimpleQuestionDef(
      id: 'mpcom2_wifi',
      topic: 'Red y Wi-Fi',
      question: '¿La red Wi-Fi de invitados está separada de la red interna de trabajo y protegida por firewall?',
      example: 'Ej.: visitas no pueden ver los ordenadores ni impresoras internas.',
    ),
  ],
  'mp.info.3': [
    SimpleQuestionDef(
      id: 'mpinfo3_laptops',
      topic: 'Cifrado de equipos',
      question: '¿Los portátiles y móviles de empresa tienen el disco cifrado para proteger los archivos ante robo o pérdida?',
      example: 'Ej.: BitLocker en Windows, FileVault en Mac y PIN/biometría en móviles.',
    ),
    SimpleQuestionDef(
      id: 'mpinfo3_servers',
      topic: 'Cifrado de equipos',
      question: '¿Las bases de datos, copias de seguridad y documentos confidenciales se guardan cifrados?',
      example: 'Ej.: almacenamiento en nube con cifrado activo y discos/backups cifrados.',
    ),
  ],

  // ======================= ISO 27001 =======================
  'A.5.1': [
    SimpleQuestionDef(
      id: 'a51_policy',
      topic: 'Política de seguridad',
      question: '¿Existe una política de seguridad formalmente aprobada por la dirección de la empresa?',
      example: 'Ej.: documento con fecha, versión y firma del gerente o comité.',
    ),
    SimpleQuestionDef(
      id: 'a51_ack',
      topic: 'Política de seguridad',
      question: '¿Los empleados han recibido esa política y queda constancia de que la conocen?',
      example: 'Ej.: envío por correo con acuse de lectura o firma al incorporarse.',
    ),
  ],
  'A.5.9': [
    SimpleQuestionDef(
      id: 'a59_hw',
      topic: 'Inventario de equipos',
      question: '¿Tenéis una lista actualizada de todos los ordenadores, servidores, móviles y programas de la empresa?',
      example: 'Ej.: Excel o herramienta IT donde consta qué equipo tiene cada empleado.',
    ),
    SimpleQuestionDef(
      id: 'a59_owner',
      topic: 'Inventario de equipos',
      question: '¿Cada equipo o sistema importante tiene un responsable y se actualiza en altas y bajas?',
      example: 'Ej.: control de entrega y devolución de portátiles.',
    ),
  ],
  'A.5.19': [
    SimpleQuestionDef(
      id: 'a519_list',
      topic: 'Proveedores externos',
      question: '¿Tenéis identificados a todos los proveedores externos que acceden a sistemas o guardan datos?',
      example: 'Ej.: hosting, facturación, correo en la nube, soporte informático.',
    ),
    SimpleQuestionDef(
      id: 'a519_clauses',
      topic: 'Proveedores externos',
      question: '¿Los contratos con esos proveedores incluyen obligaciones claras de confidencialidad y seguridad?',
      example: 'Ej.: cláusulas de seguridad, certificaciones del proveedor o revisión anual.',
    ),
  ],
  'A.5.24': [
    SimpleQuestionDef(
      id: 'a524_steps',
      topic: 'Respuesta a incidentes',
      question: '¿El equipo sabe exactamente a quién avisar si detecta un correo sospechoso, virus o pérdida de portátil?',
      example: 'Ej.: canal claro de soporte y guía rápida de actuación.',
    ),
    SimpleQuestionDef(
      id: 'a524_lessons',
      topic: 'Respuesta a incidentes',
      question: '¿Cuando ocurre un problema de seguridad, se documenta lo sucedido y se toman medidas de mejora?',
      example: 'Ej.: hoja de incidentes y mejora posterior.',
    ),
  ],
  'A.6.3': [
    SimpleQuestionDef(
      id: 'a63_training',
      topic: 'Formación del equipo',
      question: '¿Los empleados reciben formación básica al menos una vez al año sobre ciberseguridad y datos?',
      example: 'Ej.: charla anual, curso online corto o píldoras sobre contraseñas seguras.',
    ),
    SimpleQuestionDef(
      id: 'a63_phishing',
      topic: 'Formación del equipo',
      question: '¿El personal sabe reconocer correos falsos (phishing), facturas fraudulentas y enlaces peligrosos?',
      example: 'Ej.: campañas de concienciación o simulacros de phishing.',
    ),
  ],
  'A.7.1': [
    SimpleQuestionDef(
      id: 'a71_access',
      topic: 'Control de oficinas',
      question: '¿El acceso a la oficina y zonas con información sensible está controlado con llave, tarjeta o recepción?',
      example: 'Ej.: nadie ajeno puede entrar libremente a despachos o salas de archivo.',
    ),
    SimpleQuestionDef(
      id: 'a71_clean',
      topic: 'Control de oficinas',
      question: '¿Se bloquean las pantallas al levantarse y se guardan bajo llave los papeles confidenciales?',
      example: 'Ej.: bloqueo automático y mesas limpias al terminar la jornada.',
    ),
  ],
  'A.8.5': [
    SimpleQuestionDef(
      id: 'a85_strong',
      topic: 'Acceso seguro',
      question: '¿Se exigen contraseñas fuertes (largas y únicas) y bloqueo tras varios intentos fallidos?',
      example: 'Ej.: mínimo 10–12 caracteres, sin repetir contraseña en varios sitios.',
    ),
    SimpleQuestionDef(
      id: 'a85_mfa',
      topic: 'Acceso seguro',
      question: '¿Está activada la verificación en dos pasos (2FA) en correo, nube y cuentas de administrador?',
      example: 'Ej.: código de app autenticadora obligatorio al iniciar sesión.',
    ),
    SimpleQuestionDef(
      id: 'a85_minpriv',
      topic: 'Acceso seguro',
      question: '¿Cada persona tiene acceso solo a las carpetas y programas que necesita para su trabajo?',
      example: 'Ej.: perfiles sin permisos de administrador ni acceso a datos de otros departamentos.',
    ),
  ],
  'A.8.8': [
    SimpleQuestionDef(
      id: 'a88_updates',
      topic: 'Actualizaciones y antivirus',
      question: '¿Los ordenadores, móviles, servidores y programas se actualizan con regularidad cuando salen parches?',
      example: 'Ej.: actualizaciones automáticas de Windows/macOS, navegadores y software crítico.',
    ),
    SimpleQuestionDef(
      id: 'a88_antivirus',
      topic: 'Actualizaciones y antivirus',
      question: '¿Todos los equipos tienen antivirus/EDR activo y se revisan periódicamente posibles fallos?',
      example: 'Ej.: Windows Defender / EDR gestionado y revisiones de vulnerabilidades.',
    ),
  ],
  'A.8.13': [
    SimpleQuestionDef(
      id: 'a813_schedule',
      topic: 'Copias de seguridad',
      question: '¿Hay copias de seguridad automáticas de los archivos de trabajo, servidores y correo?',
      example: 'Ej.: copias diarias o semanales configuradas sin depender de hacerlo a mano.',
    ),
    SimpleQuestionDef(
      id: 'a813_restore',
      topic: 'Copias de seguridad',
      question: '¿Las copias están fuera del equipo original y se prueba periódicamente que se pueden restaurar?',
      example: 'Ej.: copia en la nube separada y prueba de recuperación confirmada.',
    ),
  ],
  'A.8.25': [
    SimpleQuestionDef(
      id: 'a825_dev',
      topic: 'Desarrollo y cambios web/app',
      question: '¿Si desarrolláis software o web propia, se prueban los cambios en un entorno separado antes de producción?',
      example: 'Ej.: si no desarrolláis software propio, marca «No aplica».',
    ),
    SimpleQuestionDef(
      id: 'a825_review',
      topic: 'Desarrollo y cambios web/app',
      question: '¿Se revisa el código y librerías para evitar fallos y nunca se suben contraseñas al código?',
      example: 'Ej.: revisión por otro compañero (PR) y escaneo de dependencias.',
    ),
  ],

  // ======================= RGPD =======================
  'RGPD-05': [
    SimpleQuestionDef(
      id: 'rgpd05_min',
      topic: 'Recogida de datos',
      question: '¿En formularios y contratos pedís solo los datos realmente necesarios e informáis para qué se usan?',
      example: 'Ej.: texto legal claro bajo el formulario de contacto o altas de clientes.',
    ),
    SimpleQuestionDef(
      id: 'rgpd05_delete',
      topic: 'Recogida de datos',
      question: '¿Borráis o bloqueáis los datos antiguos cuando ya no son necesarios ni exige la ley guardarlos?',
      example: 'Ej.: currículums antiguos o contactos inactivos que se eliminan pasado el plazo.',
    ),
  ],
  'RGPD-12': [
    SimpleQuestionDef(
      id: 'rgpd12_channel',
      topic: 'Derechos de clientes y empleados',
      question: '¿Vuestra política de privacidad indica un correo o canal para pedir ver o borrar datos personales?',
      example: 'Ej.: privacidad@tuempresa.com publicado en la web.',
    ),
    SimpleQuestionDef(
      id: 'rgpd12_sla',
      topic: 'Derechos de clientes y empleados',
      question: '¿Sabéis cómo atender y responder esas solicitudes en menos de 1 mes?',
      example: 'Ej.: procedimiento interno para verificar identidad y responder en plazo.',
    ),
  ],
  'RGPD-28': [
    SimpleQuestionDef(
      id: 'rgpd28_dpa',
      topic: 'Proveedores con datos',
      question: '¿Tenéis firmado un contrato de protección de datos (DPA) con gestoría, hosting, CRM o soporte IT?',
      example: 'Ej.: anexo RGPD firmado con la asesoría laboral/fiscal y proveedores cloud.',
    ),
    SimpleQuestionDef(
      id: 'rgpd28_list',
      topic: 'Proveedores con datos',
      question: '¿Comprobáis que esos proveedores ofrecen garantías adecuadas (especialmente fuera de la UE)?',
      example: 'Ej.: preferencia por servidores en la UE o cláusulas legales estándar.',
    ),
  ],
  'RGPD-30': [
    SimpleQuestionDef(
      id: 'rgpd30_rat',
      topic: 'Registro de tratamientos',
      question: '¿Tenéis un listado actualizado de todos los tipos de datos personales que trata la empresa?',
      example: 'Ej.: documento RAT cubriendo clientes, empleados, web y cámaras.',
    ),
    SimpleQuestionDef(
      id: 'rgpd30_detail',
      topic: 'Registro de tratamientos',
      question: '¿Ese listado indica para qué se usa cada grupo de datos, quién accede y cuánto tiempo se conservan?',
      example: 'Ej.: tabla diferenciando clientes, nóminas, videovigilancia y marketing.',
    ),
  ],
  'RGPD-32': [
    SimpleQuestionDef(
      id: 'rgpd32_access',
      topic: 'Protección de datos personales',
      question: '¿Los datos personales (clientes, nóminas, DNI) están protegidos con usuario personal y acceso limitado?',
      example: 'Ej.: no están en carpetas abiertas a toda la oficina.',
    ),
    SimpleQuestionDef(
      id: 'rgpd32_crypto',
      topic: 'Protección de datos personales',
      question: '¿Se protege esa información al enviarse por correo o guardarse en copias y portátiles?',
      example: 'Ej.: envío cifrado/con clave de documentos sensibles y discos cifrados.',
    ),
  ],
  'RGPD-33': [
    SimpleQuestionDef(
      id: 'rgpd33_protocol',
      topic: 'Fugas o brechas de datos',
      question: '¿Tenéis claro qué hacer si se filtra información personal o roban un portátil con datos?',
      example: 'Ej.: protocolo rápido para contener el error y valorar el impacto.',
    ),
    SimpleQuestionDef(
      id: 'rgpd33_72h',
      topic: 'Fugas o brechas de datos',
      question: '¿Sabéis que si la fuga supone riesgo hay que avisar a la AEPD en menos de 72 horas y registrarla?',
      example: 'Ej.: plantilla o contacto con asesor legal/DPO para notificar a tiempo.',
    ),
  ],
  'RGPD-35': [
    SimpleQuestionDef(
      id: 'rgpd35_check',
      topic: 'Tratamientos de alto riesgo',
      question: '¿Habéis revisado si tratáis datos especialmente delicados (salud, menores, biometría, seguimiento masivo)?',
      example: 'Ej.: si no tratáis datos sensibles a gran escala, anotad que no aplica.',
    ),
    SimpleQuestionDef(
      id: 'rgpd35_dpia',
      topic: 'Tratamientos de alto riesgo',
      question: '¿En caso afirmativo, se ha hecho una evaluación previa de riesgos (EIPD) antes de arrancarlo?',
      example: 'Ej.: informe de impacto firmado antes de usar biometría o perfilado.',
    ),
  ],
  'RGPD-37': [
    SimpleQuestionDef(
      id: 'rgpd37_need',
      topic: 'Delegado de Protección de Datos',
      question: '¿Habéis comprobado si vuestro sector está obligado por ley a tener un Delegado de Protección de Datos (DPD)?',
      example: 'Ej.: obligatorio en clínicas, colegios, seguridad privada o gran volumen de datos.',
    ),
    SimpleQuestionDef(
      id: 'rgpd37_aepd',
      topic: 'Delegado de Protección de Datos',
      question: '¿Si tenéis DPD (obligatorio o voluntario), está nombrado formalmente y comunicado a la AEPD?',
      example: 'Ej.: justificante en sede electrónica AEPD o nota de exención.',
    ),
  ],

  // ======================= NIS2 =======================
  'NIS2-20': [
    SimpleQuestionDef(
      id: 'nis20_board',
      topic: 'Dirección y compromiso',
      question: '¿La dirección aprueba las medidas de ciberseguridad y revisa su cumplimiento periódicamente?',
      example: 'Ej.: acta anual donde gerencia revisa incidentes, riesgos y presupuesto.',
    ),
    SimpleQuestionDef(
      id: 'nis20_train',
      topic: 'Dirección y compromiso',
      question: '¿Los directivos reciben formación periódica para entender los riesgos de ciberseguridad?',
      example: 'Ej.: sesión anual para dirección sobre ransomware y fraude del CEO.',
    ),
  ],
  'NIS2-21a': [
    SimpleQuestionDef(
      id: 'nis21a_risk',
      topic: 'Análisis de riesgos',
      question: '¿Tenéis un mapa actualizado de riesgos que cubra ordenadores, red de oficina y equipos críticos?',
      example: 'Ej.: valoración de amenazas y plan de acción con responsables.',
    ),
    SimpleQuestionDef(
      id: 'nis21a_track',
      topic: 'Análisis de riesgos',
      question: '¿Se hace seguimiento real de las mejoras pendientes cuando se detecta un riesgo alto?',
      example: 'Ej.: revisión trimestral o semestral de tareas de seguridad.',
    ),
  ],
  'NIS2-21b': [
    SimpleQuestionDef(
      id: 'nis21b_detect',
      topic: 'Gestión de incidentes',
      question: '¿Tenéis un procedimiento para detectar rápido un incidente grave y contenerlo antes de que se propague?',
      example: 'Ej.: alertas de antivirus/correo y guía rápida de aislamiento.',
    ),
    SimpleQuestionDef(
      id: 'nis21b_notify',
      topic: 'Gestión de incidentes',
      question: '¿Está previsto enviar alerta temprana en 24h e informe en 72h a las autoridades ante un ataque grave?',
      example: 'Ej.: contactos preparados de INCIBE-CERT / CSIRT.',
    ),
  ],
  'NIS2-21c': [
    SimpleQuestionDef(
      id: 'nis21c_backup',
      topic: 'Continuidad del negocio',
      question: '¿Tenéis copias de seguridad aisladas y un plan para seguir trabajando si cae vuestro servidor o internet?',
      example: 'Ej.: plan de recuperación ante desastres (DRP) y backups probados.',
    ),
    SimpleQuestionDef(
      id: 'nis21c_crisis',
      topic: 'Continuidad del negocio',
      question: '¿Sabéis en cuánto tiempo máximo podríais recuperar la actividad y quién coordina una crisis?',
      example: 'Ej.: teléfonos de emergencia fuera del correo corporativo.',
    ),
  ],
  'NIS2-21d': [
    SimpleQuestionDef(
      id: 'nis21d_vendors',
      topic: 'Seguridad de proveedores',
      question: '¿Comprobáis el nivel de seguridad de vuestros proveedores críticos antes de contratarlos?',
      example: 'Ej.: revisar certificaciones ISO 27001/ENS o cuestionario de seguridad.',
    ),
    SimpleQuestionDef(
      id: 'nis21d_contract',
      topic: 'Seguridad de proveedores',
      question: '¿Los contratos con proveedores tecnológicos obligan a avisaros rápidamente si sufren un ataque?',
      example: 'Ej.: cláusula de notificación de incidentes en contratos cloud o soporte.',
    ),
  ],
  'NIS2-21e': [
    SimpleQuestionDef(
      id: 'nis21e_patch',
      topic: 'Fallos y actualizaciones',
      question: '¿Cuando sale un fallo crítico en vuestro software, web o firewall, se corrige en pocos días?',
      example: 'Ej.: política de parcheo rápido para vulnerabilidades graves.',
    ),
    SimpleQuestionDef(
      id: 'nis21e_tests',
      topic: 'Fallos y actualizaciones',
      question: '¿Se revisa la seguridad al contratar herramientas nuevas y existe canal para reportar fallos?',
      example: 'Ej.: comprobación previa y correo de contacto de seguridad.',
    ),
  ],
  'NIS2-21h': [
    SimpleQuestionDef(
      id: 'nis21h_crypto',
      topic: 'Cifrado y doble factor',
      question: '¿Usáis cifrado en comunicaciones (HTTPS/VPN) y en equipos/backups con datos importantes?',
      example: 'Ej.: discos cifrados y tráfico cifrado en todos los servicios.',
    ),
    SimpleQuestionDef(
      id: 'nis21h_mfa',
      topic: 'Cifrado y doble factor',
      question: '¿Todos los accesos importantes usan 2FA y tenéis un canal alternativo seguro en caso de emergencia?',
      example: 'Ej.: 2FA obligatorio en correo/cloud y grupo seguro alternativo.',
    ),
  ],
  'NIS2-21g': [
    SimpleQuestionDef(
      id: 'nis21g_hygiene',
      topic: 'Higiene diaria',
      question: '¿Mantenéis buenas prácticas básicas en todos los equipos (sin admin diario, software actualizado)?',
      example: 'Ej.: cada empleado trabaja con usuario estándar.',
    ),
    SimpleQuestionDef(
      id: 'nis21g_people',
      topic: 'Higiene diaria',
      question: '¿Se forma al personal periódicamente en buenas prácticas básicas de ciberseguridad?',
      example: 'Ej.: recordatorios sobre phishing, contraseñas y bloqueo de pantallas.',
    ),
  ],
};

List<SimpleQuestionDef> getSimpleQuestionsForControl(Map<String, dynamic> ctrl) {
  final code = (ctrl['code'] ?? '') as String;
  final mapped = simpleQuestionsByControl[code];
  if (mapped != null && mapped.isNotEmpty) return mapped;
  return [
    SimpleQuestionDef(
      id: '${code}_q1',
      topic: (ctrl['domain'] ?? 'Seguridad') as String,
      question: '¿Aplicáis en el día a día medidas para «${ctrl['title'] ?? code}»?',
      example: (ctrl['description'] ?? '') as String,
    ),
    SimpleQuestionDef(
      id: '${code}_q2',
      topic: (ctrl['domain'] ?? 'Seguridad') as String,
      question: '¿Podéis demostrarlo con algún documento, captura o registro si os lo piden?',
      example: 'Ej.: ${ctrl['expected_evidence'] ?? ''}',
    ),
  ];
}

String aggregateControlAnswers(List<String> subAnswers) {
  final answered = subAnswers.where((a) => a.isNotEmpty).toList();
  if (answered.isEmpty) return '';
  if (answered.every((a) => a == 'na')) return 'na';
  final applicable = answered.where((a) => a != 'na').toList();
  if (applicable.isEmpty) return 'na';
  if (applicable.every((a) => a == 'yes')) return 'yes';
  if (applicable.every((a) => a == 'no')) return 'no';
  return 'partial';
}

const _autoNoteMarker = '[Resumen Test Rápido]';

String extractCustomNote(String existing) {
  final idx = existing.indexOf(_autoNoteMarker);
  if (idx == -1) return existing.trim();
  return existing.substring(0, idx).trim();
}

String buildControlNotes(
  List<SimpleQuestionDef> questions,
  Map<String, String> answersById,
  String customNote,
) {
  final clean = customNote.trim();
  final issues = <String>[];
  var yesCount = 0;
  var answeredCount = 0;
  for (final q in questions) {
    final ans = answersById[q.id] ?? '';
    if (ans.isEmpty) continue;
    answeredCount += 1;
    if (ans == 'yes') {
      yesCount += 1;
    } else if (ans == 'no') {
      issues.add('No: ${q.question}');
    } else if (ans == 'partial') {
      issues.add('A medias: ${q.question}');
    }
  }
  if (answeredCount == 0) return clean;
  final summary = issues.isNotEmpty
      ? '$_autoNoteMarker $yesCount/$answeredCount puntos OK. Pendiente -> ${issues.join(' | ')}'
      : '$_autoNoteMarker $yesCount/$answeredCount comprobaciones confirmadas.';
  return clean.isNotEmpty ? '$clean\n$summary' : summary;
}
