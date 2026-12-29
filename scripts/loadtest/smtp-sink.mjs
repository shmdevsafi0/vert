#!/usr/bin/env node
/**
 * Puits SMTP local pour les sondes et le test de charge.
 * Accepte tout message, ne l'envoie nulle part, journalise l'enveloppe.
 * Usage : node scripts/loadtest/smtp-sink.mjs [port]
 */
import net from "node:net";

const port = Number(process.argv[2] || 2525);

const server = net.createServer((socket) => {
  let buffer = "";
  let inData = false;
  let dataLines = 0;

  socket.setEncoding("utf8");
  socket.write("220 smtp-sink ESMTP\r\n");

  socket.on("data", (chunk) => {
    buffer += chunk;

    if (inData) {
      if (buffer.includes("\r\n.\r\n")) {
        inData = false;
        buffer = "";
        console.log(`[smtp-sink] message reçu (${dataLines} lignes)`);
        dataLines = 0;
        socket.write("250 2.0.0 queued\r\n");
        return;
      }
      dataLines += buffer.split("\r\n").length - 1;
      buffer = "";
      return;
    }

    let index = buffer.indexOf("\r\n");
    while (index !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const verb = line.split(" ")[0].toUpperCase();

      if (verb === "EHLO") {
        socket.write("250-smtp-sink\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250 OK\r\n");
      } else if (verb === "HELO") {
        socket.write("250 smtp-sink\r\n");
      } else if (verb === "AUTH") {
        socket.write("235 2.7.0 Authentication successful\r\n");
      } else if (verb === "MAIL" || verb === "RCPT" || verb === "RSET" || verb === "NOOP") {
        if (verb === "RCPT") console.log(`[smtp-sink] destinataire ${line}`);
        socket.write("250 2.1.0 OK\r\n");
      } else if (verb === "DATA") {
        inData = true;
        socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
      } else if (verb === "QUIT") {
        socket.write("221 2.0.0 Bye\r\n");
        socket.end();
      } else {
        socket.write("250 OK\r\n");
      }

      index = buffer.indexOf("\r\n");
    }
  });

  socket.on("error", () => undefined);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[smtp-sink] écoute sur 127.0.0.1:${port}`);
});
