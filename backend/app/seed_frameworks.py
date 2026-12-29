"""Preloaded cybersecurity compliance frameworks: ENS, ISO/IEC 27001:2022, RGPD/LOPDGDD, NIS2."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ControlTemplate, Framework

FRAMEWORKS_CATALOG: list[dict] = [
    {
        "code": "ENS",
        "name": "Esquema Nacional de Seguridad (ENS)",
        "version": "RD 311/2022",
        "jurisdiction": "España",
        "description": (
            "Marco normativo español de seguridad para las Administraciones Públicas y sus proveedores "
            "tecnológicos, estructurado en Marco Organizativo, Marco Operacional y Medidas de Protección."
        ),
        "controls": [
            {
                "code": "org.1",
                "domain": "Marco Organizativo",
                "title": "Política de Seguridad de la Información",
                "description": "Disponer de una política de seguridad formalmente aprobada por la dirección que defina objetivos, roles y principios.",
                "guidance": "Verificar fecha de aprobación, firma de Dirección, revisión anual y difusión a todo el personal.",
                "expected_evidence": "PDF de Política de Seguridad aprobada, acta de aprobación y justificante de publicación interna.",
                "criticality": "high",
            },
            {
                "code": "org.2",
                "domain": "Marco Organizativo",
                "title": "Normativa de Seguridad y Roles",
                "description": "Definición clara de responsables de Información, Servicio, Seguridad y Sistema, con segregación de funciones.",
                "guidance": "Comprobar nombramientos formales y matriz RACI de responsabilidades de seguridad.",
                "expected_evidence": "Documento de designación de roles ENS, organigrama y normativa de uso aceptable.",
                "criticality": "high",
            },
            {
                "code": "op.pl.1",
                "domain": "Marco Operacional - Planificación",
                "title": "Análisis de Riesgos",
                "description": "Realizar análisis de riesgos periódico (p. ej. metodología MAGERIT / PILAR) y plan de tratamiento.",
                "guidance": "Revisar alcance, activos críticos, amenazas valoradas, riesgo residual aceptado y revisión anual.",
                "expected_evidence": "Informe de Análisis de Riesgos, registro de riesgos y plan de tratamiento firmado.",
                "criticality": "critical",
            },
            {
                "code": "op.acc.1",
                "domain": "Marco Operacional - Control de Acceso",
                "title": "Identificación y Autenticación (MFA)",
                "description": "Identificación única de usuarios y autenticación reforzada (MFA) para accesos privilegiados y remotos.",
                "guidance": "Comprobar ausencia de cuentas compartidas, política de contraseñas y exigencia de doble factor.",
                "expected_evidence": "Capturas de configuración IAM/AD/MFA, listado de cuentas privilegiadas y política de accesos.",
                "criticality": "critical",
            },
            {
                "code": "op.exp.8",
                "domain": "Marco Operacional - Explotación",
                "title": "Registro de la Actividad (Logs y SIEM)",
                "description": "Registrar eventos de seguridad, proteger la integridad de los logs y garantizar su retención.",
                "guidance": "Validar sincronización NTP, centralización en SIEM, retención mínima y control de acceso a registros.",
                "expected_evidence": "Capturas de panel SIEM, política de retención de logs y muestra de registros sincronizados.",
                "criticality": "high",
            },
            {
                "code": "op.exp.10",
                "domain": "Marco Operacional - Explotación",
                "title": "Gestión de Incidentes de Seguridad",
                "description": "Procedimiento de detección, clasificación, respuesta y notificación al CCN-CERT / INCIBE-CERT.",
                "guidance": "Revisar tiempos de respuesta, playbooks, registro de incidentes y pruebas de simulacro.",
                "expected_evidence": "Procedimiento de respuesta a incidentes, registro histórico y evidencia de contacto CERT.",
                "criticality": "critical",
            },
            {
                "code": "op.cont.2",
                "domain": "Marco Operacional - Continuidad",
                "title": "Plan de Continuidad y Copias de Seguridad",
                "description": "Disponer de copias de seguridad periódicas cifradas, aisladas (regla 3-2-1) y probadas mediante restauraciones.",
                "guidance": "Verificar evidencia real de pruebas de restauración recientes y tiempos RTO/RPO.",
                "expected_evidence": "Acta de prueba de restauración, capturas de política de backups y Plan de Continuidad.",
                "criticality": "critical",
            },
            {
                "code": "mp.if.1",
                "domain": "Medidas de Protección - Instalaciones",
                "title": "Seguridad Física y Control de Acceso a CPD/Rack",
                "description": "Áreas seguras con cerradura, control de visitas, climatización, SAI y protección contra incendios.",
                "guidance": "Inspección in situ del cuarto de comunicaciones/CPD: fotos de rack cerrado, registro de visitas y extintores.",
                "expected_evidence": "Fotografías del CPD/rack, registro de acceso físico, contrato de mantenimiento de SAI y climatización.",
                "criticality": "high",
            },
            {
                "code": "mp.com.2",
                "domain": "Medidas de Protección - Comunicaciones",
                "title": "Protección de la Confidencialidad en Comunicaciones",
                "description": "Cifrado de comunicaciones mediante TLS 1.2+/1.3, VPN seguras y segmentación de redes (VLAN/Firewall).",
                "guidance": "Verificar certificados vigentes, ausencia de protocolos obsoletos (SSLv3, TLS 1.0/1.1) y reglas de firewall.",
                "expected_evidence": "Informe SSL/TLS, diagrama de segmentación de red y exportación de reglas perimetrales.",
                "criticality": "high",
            },
            {
                "code": "mp.info.3",
                "domain": "Medidas de Protección - Información",
                "title": "Cifrado y Protección de Datos en Reposo",
                "description": "Proteger la información sensible almacenada en servidores, bases de datos y portátiles mediante cifrado fuerte.",
                "guidance": "Comprobar cifrado de disco completo (BitLocker/FileVault/LUKS) y cifrado en bases de datos/backups.",
                "expected_evidence": "Capturas de estado de cifrado de endpoints y configuración de cifrado en BD/almacenamiento.",
                "criticality": "high",
            },
        ],
    },
    {
        "code": "ISO27001",
        "name": "ISO/IEC 27001:2022 (SGSI)",
        "version": "2022",
        "jurisdiction": "Internacional",
        "description": (
            "Estándar internacional para establecer, implementar, mantener y mejorar continuamente un "
            "Sistema de Gestión de Seguridad de la Información (Anexo A: Organizacionales, Personas, Físicos y Tecnológicos)."
        ),
        "controls": [
            {
                "code": "A.5.1",
                "domain": "A.5 Controles Organizacionales",
                "title": "Políticas para la Seguridad de la Información",
                "description": "Definir, aprobar por la dirección, publicar, comunicar y revisar periódicamente las políticas de seguridad.",
                "guidance": "Revisar control de versiones, aprobación de alta dirección y evidencias de lectura por empleados.",
                "expected_evidence": "Política SGSI firmada, matriz de políticas temáticas y acuse de recibo del personal.",
                "criticality": "high",
            },
            {
                "code": "A.5.9",
                "domain": "A.5 Controles Organizacionales",
                "title": "Inventario de Información y Otros Activos Asociados",
                "description": "Mantener un inventario actualizado de activos de información, sistemas, software y propietarios asignados.",
                "guidance": "Verificar que el inventario incluye propietario, clasificación, ubicación y actualización reciente.",
                "expected_evidence": "Exportación de CMDB o inventario de activos (XLSX/CSV) con responsables asignados.",
                "criticality": "high",
            },
            {
                "code": "A.5.19",
                "domain": "A.5 Controles Organizacionales",
                "title": "Seguridad de la Información en las Relaciones con Proveedores",
                "description": "Evaluar y gestionar los riesgos de seguridad introducidos por terceros y proveedores cloud/TI.",
                "guidance": "Comprobar cláusulas de seguridad en contratos, SLAs y evaluaciones periódicas a proveedores críticos.",
                "expected_evidence": "Listado de proveedores críticos, cuestionarios de seguridad y anexos contractuales.",
                "criticality": "medium",
            },
            {
                "code": "A.5.24",
                "domain": "A.5 Controles Organizacionales",
                "title": "Planificación y Preparación de Gestión de Incidentes",
                "description": "Planificar y preparar la gestión de incidentes definiendo roles, responsabilidades y procedimientos.",
                "guidance": "Validar plan de respuesta, matriz de escalado y lecciones aprendidas de incidentes o simulacros.",
                "expected_evidence": "Plan de Gestión de Incidentes, registro de tickets de incidentes y actas post-mortem.",
                "criticality": "critical",
            },
            {
                "code": "A.6.3",
                "domain": "A.6 Controles de Personas",
                "title": "Concienciación, Educación y Formación en Seguridad",
                "description": "El personal recibe formación y actualizaciones periódicas en seguridad de la información y phishing.",
                "guidance": "Verificar porcentaje de finalización anual, materiales formativos y campañas de simulación.",
                "expected_evidence": "Certificados/listado de asistencia a formación anual e informe de campañas anti-phishing.",
                "criticality": "medium",
            },
            {
                "code": "A.7.1",
                "domain": "A.7 Controles Físicos",
                "title": "Perímetros de Seguridad Física",
                "description": "Definir y utilizar perímetros físicos para proteger áreas que contengan información y sistemas críticos.",
                "guidance": "Inspeccionar accesos con tarjeta/llave, CCTV, recepción y protección de salas técnicas.",
                "expected_evidence": "Fotografías de perímetro y accesos controlados, plano de zonas seguras y log de accesos.",
                "criticality": "high",
            },
            {
                "code": "A.8.5",
                "domain": "A.8 Controles Tecnológicos",
                "title": "Autenticación Segura",
                "description": "Implementar tecnologías y procedimientos de autenticación segura basados en el riesgo y restricciones de acceso.",
                "guidance": "Comprobar MFA obligatorio, gestión de sesiones, bloqueo ante fuerza bruta y almacenamiento seguro de credenciales.",
                "expected_evidence": "Capturas de configuración IdP/MFA, política de contraseñas y pruebas de bloqueo.",
                "criticality": "critical",
            },
            {
                "code": "A.8.8",
                "domain": "A.8 Controles Tecnológicos",
                "title": "Gestión de Vulnerabilidades Técnicas",
                "description": "Obtener información sobre vulnerabilidades técnicas, evaluar la exposición y aplicar parches según criticidad.",
                "guidance": "Revisar escaneos periódicos (Nessus/OpenVAS/Dependabot), SLAs de parcheo y remediación verificada.",
                "expected_evidence": "Informe de escaneo de vulnerabilidades, registro de parcheo y evidencias de mitigación.",
                "criticality": "critical",
            },
            {
                "code": "A.8.13",
                "domain": "A.8 Controles Tecnológicos",
                "title": "Copias de Seguridad de la Información",
                "description": "Mantener y probar periódicamente copias de seguridad de la información, software y sistemas.",
                "guidance": "Comprobar frecuencia, inmutabilidad/aislamiento, cifrado y evidencias de restauración exitosa.",
                "expected_evidence": "Capturas de consola de backup y registro firmado de pruebas de restauración.",
                "criticality": "critical",
            },
            {
                "code": "A.8.25",
                "domain": "A.8 Controles Tecnológicos",
                "title": "Ciclo de Vida de Desarrollo Seguro (SDLC)",
                "description": "Establecer y aplicar reglas para el desarrollo seguro de software y sistemas (revisión de código, SAST/DAST).",
                "guidance": "Comprobar ramas protegidas, revisiones por pares (PR), análisis de dependencias y separación de entornos.",
                "expected_evidence": "Capturas de CI/CD, reglas de protección de ramas en GitHub e informes SAST/análisis de código.",
                "criticality": "high",
            },
        ],
    },
    {
        "code": "RGPD",
        "name": "RGPD y LOPDGDD (Protección de Datos)",
        "version": "UE 2016/679 + LO 3/2018",
        "jurisdiction": "Unión Europea / España",
        "description": (
            "Cumplimiento en materia de protección de datos personales: Registro de Actividades de Tratamiento (RAT), "
            "derechos de los interesados, seguridad del tratamiento (Art. 32), brechas (Art. 33) y EIPD (Art. 35)."
        ),
        "controls": [
            {
                "code": "RGPD-05",
                "domain": "Principios y Licitud",
                "title": "Licitud, Minimización y Limitación del Plazo de Conservación",
                "description": "Cada tratamiento cuenta con base jurídica válida (Art. 6), recoge solo datos necesarios y define plazos de supresión.",
                "guidance": "Revisar formularios, textos de consentimiento, políticas de retención y borrado seguro.",
                "expected_evidence": "Cláusulas informativas, tabla de plazos de conservación y evidencias de consentimiento.",
                "criticality": "high",
            },
            {
                "code": "RGPD-12",
                "domain": "Transparencia y Derechos",
                "title": "Atención a Derechos ARCO-POL",
                "description": "Canal habilitado y procedimiento para responder solicitudes de acceso, rectificación, supresión y oposición en plazo (1 mes).",
                "guidance": "Verificar canal publicado en política de privacidad y registro de solicitudes atendidas.",
                "expected_evidence": "Procedimiento de atención de derechos, capturas de política de privacidad y registro de casos.",
                "criticality": "medium",
            },
            {
                "code": "RGPD-28",
                "domain": "Terceros y Encargados",
                "title": "Contratos de Encargado de Tratamiento (DPA)",
                "description": "Suscribir contratos conforme al Art. 28 RGPD con todos los proveedores que accedan a datos personales.",
                "guidance": "Comprobar que SaaS, hosting, asesorías y proveedores cloud tienen DPA firmado y garantías adecuadas.",
                "expected_evidence": "Listado de encargados y copias de contratos DPA / cláusulas de protección de datos.",
                "criticality": "high",
            },
            {
                "code": "RGPD-30",
                "domain": "Responsabilidad Proactiva",
                "title": "Registro de Actividades de Tratamiento (RAT)",
                "description": "Mantener actualizado el inventario de tratamientos de datos personales con finalidades, categorías y medidas de seguridad.",
                "guidance": "Verificar actualización anual y cobertura de todos los departamentos (RRHH, clientes, videovigilancia, web).",
                "expected_evidence": "Documento RAT actualizado (PDF/XLSX) aprobado por el responsable o DPD.",
                "criticality": "high",
            },
            {
                "code": "RGPD-32",
                "domain": "Seguridad del Tratamiento",
                "title": "Medidas Técnicas y Organizativas Apropiadas",
                "description": "Aplicar seudonimización, cifrado, confidencialidad, integridad, disponibilidad y resiliencia proporcionales al riesgo.",
                "guidance": "Validar controles de acceso por mínimo privilegio, cifrado en tránsito/reposo y pruebas periódicas.",
                "expected_evidence": "Evaluación de medidas técnicas, informes de auditoría y capturas de cifrado/control de acceso.",
                "criticality": "critical",
            },
            {
                "code": "RGPD-33",
                "domain": "Gestión de Brechas",
                "title": "Notificación de Brechas de Seguridad (< 72 horas)",
                "description": "Procedimiento para evaluar brechas de datos personales, documentarlas y notificar a la AEPD en menos de 72 horas.",
                "guidance": "Comprobar existencia de registro interno de brechas y plantilla de notificación a la AEPD y afectados.",
                "expected_evidence": "Protocolo de gestión de brechas, registro de incidentes y plantillas de comunicación.",
                "criticality": "critical",
            },
            {
                "code": "RGPD-35",
                "domain": "Evaluación de Impacto",
                "title": "Evaluación de Impacto en Protección de Datos (EIPD/DPIA)",
                "description": "Realizar EIPD previa para tratamientos de alto riesgo (perfilado, datos sensibles a gran escala, biometría).",
                "guidance": "Comprobar análisis de necesidad de EIPD y documentación completa de riesgos y medidas mitigadoras.",
                "expected_evidence": "Informe de EIPD firmado o análisis documentado de no obligatoriedad.",
                "criticality": "high",
            },
            {
                "code": "RGPD-37",
                "domain": "Gobernanza",
                "title": "Designación y Comunicación del DPD / DPO",
                "description": "Evaluar obligación de Delegado de Protección de Datos, designarlo con independencia y comunicarlo a la AEPD.",
                "guidance": "Verificar justificante de inscripción en la AEPD o informe justificativo de exención.",
                "expected_evidence": "Resolución/nombramiento del DPD y justificante de registro en sede electrónica AEPD.",
                "criticality": "medium",
            },
        ],
    },
    {
        "code": "NIS2",
        "name": "Directiva NIS2 (Seguridad de Redes y Sistemas)",
        "version": "Directiva (UE) 2022/2555",
        "jurisdiction": "Unión Europea",
        "description": (
            "Directiva europea de ciberseguridad para entidades esenciales e importantes: gobernanza de dirección, "
            "gestión de riesgos técnicos (Art. 21), cadena de suministro y notificación escalonada de incidentes (Art. 23)."
        ),
        "controls": [
            {
                "code": "NIS2-20",
                "domain": "Gobernanza",
                "title": "Responsabilidad y Formación de los Órganos de Dirección",
                "description": "El órgano de dirección aprueba las medidas de gestión de riesgos, supervisa su aplicación y recibe formación periódica.",
                "guidance": "Verificar actas del consejo/dirección aprobando el plan de ciberseguridad y formación directiva.",
                "expected_evidence": "Acta de aprobación de medidas por Dirección y certificados de formación en ciberseguridad.",
                "criticality": "high",
            },
            {
                "code": "NIS2-21a",
                "domain": "Gestión de Riesgos (Art. 21)",
                "title": "Políticas de Análisis de Riesgos y Seguridad de Sistemas",
                "description": "Enfoque multirriesgo para proteger redes, sistemas de información y su entorno físico.",
                "guidance": "Comprobar metodología de riesgos actualizada, cobertura OT/IT y seguimiento de planes de acción.",
                "expected_evidence": "Política y matriz de gestión de riesgos aprobada y actualizada.",
                "criticality": "critical",
            },
            {
                "code": "NIS2-21b",
                "domain": "Gestión de Riesgos (Art. 21)",
                "title": "Gestión de Incidentes y Notificación 24h / 72h / 1 mes",
                "description": "Capacidad de alerta temprana en 24h, notificación formal en 72h e informe final en 1 mes ante el CSIRT nacional.",
                "guidance": "Revisar procedimientos de escalado rápido, contactos CSIRT y pruebas de tiempos de respuesta.",
                "expected_evidence": "Procedimiento de notificación NIS2 (24h/72h/30d), playbooks y resultados de simulacro.",
                "criticality": "critical",
            },
            {
                "code": "NIS2-21c",
                "domain": "Gestión de Riesgos (Art. 21)",
                "title": "Continuidad de Negocio y Recuperación ante Desastres",
                "description": "Gestión de copias de seguridad, recuperación ante desastres (DRP) y gestión de crisis.",
                "guidance": "Validar BIA, planes DRP, backups offline/inmutables y pruebas periódicas de recuperación.",
                "expected_evidence": "Plan DRP/BCP, informe de simulacro de crisis y logs de restauración de backups.",
                "criticality": "critical",
            },
            {
                "code": "NIS2-21d",
                "domain": "Cadena de Suministro",
                "title": "Seguridad en la Cadena de Suministro y Proveedores",
                "description": "Evaluar vulnerabilidades específicas de cada proveedor directo y la calidad de sus prácticas de ciberseguridad.",
                "guidance": "Comprobar inventario de proveedores críticos, auditorías/certificaciones (ENS/ISO) y SBOM cuando aplique.",
                "expected_evidence": "Evaluaciones de riesgo de proveedores, certificados recibidos y cláusulas de ciberseguridad.",
                "criticality": "high",
            },
            {
                "code": "NIS2-21e",
                "domain": "Desarrollo y Vulnerabilidades",
                "title": "Seguridad en Adquisición, Desarrollo y Divulgación de Vulnerabilidades",
                "description": "Prácticas seguras de adquisición/desarrollo, parcheo ágil y gestión coordinada de vulnerabilidades.",
                "guidance": "Revisar política de divulgación responsable (security.txt), gestión de parches y pruebas de seguridad.",
                "expected_evidence": "Informes de pentesting/vulnerabilidades, SLA de parcheo y evidencia de security.txt.",
                "criticality": "high",
            },
            {
                "code": "NIS2-21h",
                "domain": "Criptografía y Control de Acceso",
                "title": "Políticas de Criptografía, Cifrado y Autenticación Multifactor",
                "description": "Uso sistemático de criptografía robusta, MFA/autenticación continua y comunicaciones seguras de emergencia.",
                "guidance": "Validar gestión de claves, cobertura MFA en servicios críticos y canales alternativos cifrados.",
                "expected_evidence": "Política criptográfica, capturas de MFA obligatorio y configuración de canales seguros.",
                "criticality": "critical",
            },
            {
                "code": "NIS2-21g",
                "domain": "Higiene Cibernética",
                "title": "Prácticas Básicas de Ciberhigiene y Formación",
                "description": "Programa continuo de ciberhigiene: inventario, actualizaciones, mínimo privilegio y formación del personal.",
                "guidance": "Verificar métricas de cumplimiento de parches, endurecimiento (hardening) y formación anual.",
                "expected_evidence": "Guías de hardening, informe de formación anual y estado de cumplimiento de endpoints.",
                "criticality": "medium",
            },
        ],
    },
]


def seed_frameworks(db: Session) -> None:
    """Idempotently populate compliance frameworks and control templates."""
    for fw_data in FRAMEWORKS_CATALOG:
        fw = db.scalar(select(Framework).where(Framework.code == fw_data["code"]))
        if not fw:
            fw = Framework(
                code=fw_data["code"],
                name=fw_data["name"],
                version=fw_data["version"],
                jurisdiction=fw_data["jurisdiction"],
                description=fw_data["description"],
            )
            db.add(fw)
            db.flush()

        existing_codes = {
            c.code
            for c in db.scalars(
                select(ControlTemplate).where(ControlTemplate.framework_id == fw.id)
            ).all()
        }
        for ctrl in fw_data["controls"]:
            if ctrl["code"] not in existing_codes:
                db.add(
                    ControlTemplate(
                        framework_id=fw.id,
                        code=ctrl["code"],
                        domain=ctrl["domain"],
                        title=ctrl["title"],
                        description=ctrl["description"],
                        guidance=ctrl["guidance"],
                        expected_evidence=ctrl["expected_evidence"],
                        criticality=ctrl["criticality"],
                    )
                )
    db.commit()
