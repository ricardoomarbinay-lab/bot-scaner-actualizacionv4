import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "./config.js";
import { guildState, saveState } from "./store.js";
import {
  bienvenidaActiva,
  enviarBienvenida,
  resolverCanalBienvenida,
} from "./welcome.js";

const welcome = {
  data: new SlashCommandBuilder()
    .setName("bienvenida")
    .setDescription("Configura el sistema de bienvenida")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName("canal")
        .setDescription("Elige el canal donde se publican las bienvenidas")
        .addChannelOption((o) =>
          o
            .setName("canal")
            .setDescription("Canal de bienvenida (vacío = ver el actual)")
            .addChannelTypes(0, 5)
            .setRequired(false)
        )
    )
    .addSubcommand((s) =>
      s.setName("test").setDescription("Envía una bienvenida de prueba con tu cuenta")
    )
    .addSubcommand((s) => s.setName("activar").setDescription("Activa las bienvenidas"))
    .addSubcommand((s) =>
      s.setName("desactivar").setDescription("Desactiva las bienvenidas (el autorole sigue)")
    )
    .addSubcommand((s) => s.setName("estado").setDescription("Muestra la configuración actual")),
  async execute(interaction) {
    // Defer inmediato: evita "La aplicación no ha respondido" si el envío
    // de la tarjeta o la consulta del canal tardan más de 3 segundos.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const sub = interaction.options.getSubcommand();
    const g = guildState(interaction.guildId);

    if (sub === "canal") {
      const canal = interaction.options.getChannel("canal");
      const actual = await resolverCanalBienvenida(interaction.guild);

      if (!canal) {
        return interaction.editReply({
          content: actual
            ? `📢 Canal de bienvenida actual: ${actual}`
            : "⚠️ No hay canal de bienvenida configurado.",
        });
      }

      const permisos = canal.permissionsFor(interaction.guild.members.me);
      const faltan = [
        [PermissionFlagsBits.ViewChannel, "Ver canal"],
        [PermissionFlagsBits.SendMessages, "Enviar mensajes"],
        [PermissionFlagsBits.EmbedLinks, "Insertar enlaces"],
      ]
        .filter(([f]) => !permisos?.has(f))
        .map(([, n]) => n);

      if (faltan.length) {
        return interaction.editReply({
          content: `❌ Al bot le falta en ${canal}: **${faltan.join(", ")}**.`,
        });
      }

      g.welcomeChannelId = canal.id;
      saveState();

      return interaction.editReply({
        content: `✅ Las bienvenidas se van a publicar en ${canal}.\nUsá \`/bienvenida test\` para ver cómo queda.`,
      });
    }

    if (sub === "test") {
      const msg = await enviarBienvenida(interaction.member, { test: true });
      if (!msg) {
        return interaction.editReply({
          content:
            "❌ No pude enviar la bienvenida. Revisá el canal configurado y los permisos.",
        });
      }
      return interaction.editReply({
        content: `✅ Bienvenida de prueba enviada: ${msg.url}`,
      });
    }

    if (sub === "activar" || sub === "desactivar") {
      g.welcomeEnabled = sub === "activar";
      saveState();
      return interaction.editReply({
        content:
          sub === "activar"
            ? "✅ Bienvenidas activadas. El autorole sigue funcionando."
            : "⏸️ Bienvenidas desactivadas. El autorole sigue funcionando.",
      });
    }

    const canal = await resolverCanalBienvenida(interaction.guild);
    const rol = interaction.guild.roles.cache.get(config.roles.member);

    return interaction.editReply({
      content:
        `**Bienvenidas:** ${bienvenidaActiva(interaction.guildId) ? "🟢 activas" : "🔴 desactivadas"}\n` +
        `**Canal:** ${canal ?? "⚠️ sin configurar"}\n` +
        `**Autorole:** ${rol ?? "⚠️ sin rol configurado"}\n` +
        `**Estilo:** tarjeta Components V2 (con fallback a embed)\n` +
        `**Botones:** Reglas · Abrir ticket · Preguntas frecuentes`,
    });
  },
};

export const welcomeCommands = [welcome];
