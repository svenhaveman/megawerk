output "url" {
  value = local.app_url
}

output "container_domain" {
  description = "Point a CNAME for your own domain here."
  value       = scaleway_container.web.public_endpoint
}

output "registry" {
  value = scaleway_registry_namespace.app.endpoint
}

output "bucket" {
  value = scaleway_object_bucket.drive.name
}

output "mail_dns_records" {
  description = "Add these at your DNS provider to verify the mail domain."
  value = local.mail ? {
    spf  = "TXT  ${var.mail_domain}  \"v=spf1 ${scaleway_tem_domain.mail[0].spf_config} -all\""
    dkim = "TXT  ${scaleway_tem_domain.mail[0].dkim_name}  \"${scaleway_tem_domain.mail[0].dkim_config}\""
    mx   = "MX   ${var.mail_domain}  ${scaleway_tem_domain.mail[0].mx_config}"
  } : null
}

output "collab_url" {
  description = "WebSocket address of the collaboration server; empty without a custom domain."
  value       = local.collab ? scaleway_container.collab[0].public_endpoint : ""
}

output "mail_server_dns_records" {
  description = "For receiving mail: point the mail server's name at it, the mailbox domain's MX at that name, and publish the DKIM key MegaWerk signs with. (A TXT value over 255 characters goes in as several quoted strings.)"
  value = var.mailbox_domain != "" ? merge(
    {
      dkim = "TXT  megawerk._domainkey.${var.mailbox_domain}  \"v=DKIM1; k=rsa; p=${local.dkim_public}\""
    },
    local.mail_server ? {
      a  = "A    ${var.mail_hostname}  ${scaleway_instance_ip.mail[0].address}"
      mx = var.edition == "cloud" ? "MX   *.${var.mailbox_domain}  10 ${var.mail_hostname}" : "MX   ${var.mailbox_domain}  10 ${var.mail_hostname}"
    } : {},
  ) : null
}

output "meet_dns_records" {
  description = "For Meet: point the media server's name at its address."
  value       = local.meet ? { a = "A    ${var.meet_hostname}  ${scaleway_instance_ip.meet[0].address}" } : null
}
