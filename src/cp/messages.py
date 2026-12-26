# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Every error the control plane shows or returns, in one place: a stable code, a short title and plain sentences.

Each message says what happened, what it means and what to do next. A customer never reads an operator detail:
where the two differ, an entry carries the customer's own title and text.
"""
import logging
import os
import re
from typing import NamedTuple

from fastapi import HTTPException
from fastapi.responses import JSONResponse

SUPPORT = "support@cxt2.xyz"
log = logging.getLogger("cp")


class Entry(NamedTuple):
    status: int
    title: str
    text: str
    customer: tuple[str, str] | None = None  # the title and text a customer reads instead
    public: bool = False  # a customer may read the text as it is


DOWN = ("Not available right now", "This part of your account is not available right now. Try again in a few "
        f"minutes, and contact {SUPPORT} if it keeps happening.")
SLOW_CHANGE = ("Still working", "This is taking longer than expected. Refresh the page in a minute to check whether "
               "the change went through before you try again.")
PAYMENTS_DOWN = ("Payments not available", "Payments are not working right now, and nothing was charged. Try again "
                 f"in a few minutes, and contact {SUPPORT} if it keeps happening.")

ENTRIES: dict[str, Entry] = {
    # Sign-in and sessions
    "session_expired": Entry(401, "Signed out", "Your session has ended. Sign in again to continue.", public=True),
    "signin_expired": Entry(400, "Sign-in expired", "Your sign-in took too long and expired. Sign in again.",
                            public=True),
    "signin_mismatch": Entry(400, "Sign-in not completed", "This sign-in does not match the one you started. Close "
                             "this tab and sign in again.", public=True),
    "signin_refused": Entry(401, "Sign-in refused", "The sign-in service did not accept this sign-in. Sign in again, "
                            f"and contact {SUPPORT} if it keeps happening.", public=True),
    "signin_invalid": Entry(401, "Sign-in not verified", "Your sign-in could not be verified. Sign in again, and "
                            f"contact {SUPPORT} if it keeps happening.", public=True),
    "signin_no_access": Entry(403, "No access", "The account {who} has no access to this console. Ask an "
                              "administrator to add it to the operators or viewers.", public=True),
    # Permissions
    "address_closed": Entry(403, "Not available", "This address is not open to anyone. Check the link and try "
                            "again.", public=True),
    "console_only": Entry(403, "Change not allowed", "Changes can only be made from the console. Reload the console "
                          "and try again.", public=True),
    "customers_only": Entry(403, "Customer pages", "These pages are for customer accounts. Operators use the operator "
                            "console instead.", public=True),
    "operators_only": Entry(403, "Operators only", "This page is for operators. Sign in with an operator account to "
                            "open it.", public=True),
    "viewer_read_only": Entry(403, "View only", "Your account can view the console but not change it. Ask an "
                              "administrator for edit access."),
    "owner_only": Entry(403, "Owner only", "Only the account owner can manage billing. Ask the owner to make this "
                        "change.", public=True),
    # Input
    "invalid_field": Entry(422, "Check your input", "The {field} is not valid. Check it and try again.", public=True),
    "missing_field": Entry(422, "Check your input", "The {field} is missing. Fill it in and try again.", public=True),
    "short_field": Entry(422, "Check your input", "The {field} is too short. Use at least {size} characters.",
                         public=True),
    "long_field": Entry(422, "Check your input", "The {field} is too long. Use at most {size} characters.",
                        public=True),
    "empty_request": Entry(422, "Check your input", "Nothing was sent. Fill in the form and try again.", public=True),
    "month_invalid": Entry(400, "Invalid month", "The month is not valid. Write it as year and month, such as "
                           "2026-12."),
    # Not found
    "not_found": Entry(404, "Page not found", "This address does not exist. Check the link and try again.",
                       public=True),
    "method_not_allowed": Entry(405, "Not allowed", "This address does not take that kind of request. Reload the "
                                "page and try again.", public=True),
    "request_refused": Entry(400, "Request not accepted", "This request was not accepted. Reload the page and try "
                             "again.", public=True),
    "console_missing": Entry(503, "Console not available", "The console files are missing from this server. Rebuild "
                             "and deploy the control plane again.", public=True),
    "gateway_unknown": Entry(404, "Gateway not found", "There is no gateway called {gateway}. Check the name, or "
                             "register the gateway first."),
    "org_unknown": Entry(404, "Organization not found", "There is no organization {org}. Refresh the list to see the "
                         "current organizations."),
    "org_not_found": Entry(404, "Organization not found", "This organization was not found, or you no longer have "
                           "access to it. Go back to your account to see your organizations.", public=True),
    "tenant_unknown": Entry(404, "Tenant not found", "There is no tenant {tenant}. Refresh the list to see the "
                            "current tenants."),
    "plan_unknown": Entry(404, "Plan not found", "There is no plan {plan}. Refresh the list to see the current "
                          "plans."),
    "module_unknown": Entry(404, "Module not found", "{who} has no module called {module}. Pick a module from the "
                            "list."),
    "job_unknown": Entry(404, "Job not found", "This module job is no longer known. Refresh the Modules page to see "
                         "the current state."),
    "mail_template_unknown": Entry(404, "Template not found", "There is no mail template called {template}. Pick a "
                                   "template from the list."),
    "mail_entry_unknown": Entry(404, "Message not found", "This message is no longer in the mail log. Refresh the "
                                "page to see the current log."),
    "invoice_per_org": Entry(404, "Invoice per organization", "Invoices are made for each organization. Open the "
                             "organization and make its invoice there."),
    "upgrade_no_match": Entry(404, "No organizations match", "No organization matches that choice, so nothing was "
                              "changed. Pick another target and try again."),
    # Conflicts and duplicates
    "plan_exists": Entry(409, "Plan exists", "A plan with the handle {plan} already exists. Pick another handle."),
    "org_exists": Entry(409, "Organization exists", "An organization with the handle {org} already exists. Pick "
                        "another handle."),
    "tenant_taken": Entry(409, "Handle taken", "The handle {handle} is already in use on this gateway. Pick another "
                          "handle."),
    "tenant_handle_reserved": Entry(400, "Handle reserved", "Handles made of u- and 12 letters or digits are kept for "
                                    "people who sign up on a gateway. Pick another handle."),
    "plan_default": Entry(409, "Plan in use", "New organizations start on this plan, so it cannot be deleted. Turn "
                          "it off instead to stop new sign-ups on it."),
    "plan_used": Entry(409, "Plan in use", "This plan is used by {orgs}, so it cannot be deleted. Move them to another "
                       "plan first."),
    "org_has_children": Entry(400, "Organizations inside", "This organization has other organizations inside it. "
                              "Delete those first."),
    "org_plan_subscribed": Entry(409, "Plan set by subscription", "This organization's plan follows its paid "
                                 "subscription, so it was not changed. Change the subscription instead."),
    "tenant_no_plan": Entry(409, "No tenant plan", "A tenant has no plan of its own. Change the plan of one of its "
                            "organizations instead."),
    "gateway_moved_unreachable": Entry(409, "Address not answering", "The gateway does not answer at the new "
                                       "address, so it was not saved. Check the address, or turn on Save even if it "
                                       "does not answer."),
    "intelligence_unsupported": Entry(409, "Gateway update needed", "{who} is too old to manage intelligence from "
                                      "here. Update the gateway, then try again."),
    # Limits
    "org_limit": Entry(409, "Limit reached", "This tenant already has {cap} organizations, the most it can have. "
                       "Delete one before you add another."),
    "checkout_too_many": Entry(429, "Too many tries", "You checked too many times in a short while. Wait a minute "
                               "and try again.", public=True),
    "signup_too_many": Entry(429, "Too many sign-ups", "Too many sign-ups came from your network. Try again in an "
                             "hour.", public=True),
    "events_stopping": Entry(503, "Restarting", "The control plane is restarting. Live updates come back by "
                             "themselves in a moment.", public=True),
    "events_full": Entry(429, "Live updates paused", "Too many live connections are open. The page tries again by "
                         "itself in a moment.", public=True),
    "events_yours": Entry(429, "Too many tabs", "You have too many tabs with live updates open. Close a tab to free "
                          "one.", public=True),
    "events_topic": Entry(400, "Unknown topic", "{topic} is not a live update topic. Reload the page and try again.",
                          public=True),
    # Plans and plan rules
    "plan_limit_unknown": Entry(400, "Unknown limit", "{limit} is not a limit gateways enforce. Remove it and save "
                                "again."),
    "model_unknown": Entry(400, "Unknown model", "{model} is not an available {kind}. Pick one from the list."),
    "plan_features_invalid": Entry(400, "Invalid features", "Intelligence features must be known features, each "
                                   "turned on or off. Reload the page and save again."),
    "feature_unknown": Entry(400, "Unknown feature", "{feature} is not an intelligence feature. Reload the page and "
                             "try again."),
    # Customer billing
    "plan_not_offered": Entry(400, "Plan not available", "This plan is not available. Pick another plan from the "
                              "list.", public=True),
    "plan_free": Entry(400, "No payment needed", "The {plan} plan is free, so there is nothing to pay. Pick a paid "
                       "plan to upgrade.", public=True),
    "plan_not_ready": Entry(409, "Plan not ready", "This plan cannot be bought yet. Try again in a few minutes, and "
                            f"contact {SUPPORT} if it keeps happening.", public=True),
    "plan_already_paid": Entry(409, "Plan already active", "This organization already has a paid plan. Use Change "
                               "plan to switch to another one.", public=True),
    "plan_none": Entry(409, "No paid plan", "This organization does not have a paid plan yet. Pick a plan first.",
                       public=True),
    "plan_same": Entry(409, "Same plan", "This organization is already on that plan. Pick a different plan to "
                       "switch.", public=True),
    "billing_nothing": Entry(409, "Nothing to manage", "There is no billing to manage yet. Pick a paid plan first.",
                             public=True),
    "billing_unavailable": Entry(503, *PAYMENTS_DOWN, public=True),
    "checkout_not_found": Entry(404, "Checkout not found", "This checkout was not found. Open Plans and start again.",
                                public=True),
    "checkout_unconfirmed": Entry(502, "Payment not confirmed yet", "Your payment could not be confirmed yet. "
                                  f"Refresh the page in a minute, and contact {SUPPORT} if your plan does not change.",
                                  public=True),
    "card_declined": Entry(402, "Card declined", "Your card was declined, and nothing was charged. Try another card "
                           "or contact your bank.", public=True),
    "payment_failed": Entry(502, "Payment provider not answering", "The payment provider did not accept the request. "
                            "Try again in a minute, and check its dashboard if it keeps happening.",
                            customer=PAYMENTS_DOWN),
    # Account
    "account_confirm": Entry(400, "Confirmation needed", "Type your account ID exactly as shown to confirm.",
                             public=True),
    "account_paid": Entry(409, "Paid plans active", "Cancel your paid plans before you delete your account.",
                          public=True),
    "account_delete_support": Entry(409, "Contact support", "This account cannot be deleted here yet. Contact "
                                    f"{SUPPORT} and we will delete it for you.", public=True),
    "account_signin_delete": Entry(502, "Account not deleted", "Your sign-in could not be deleted, so the account "
                                   f"stays open. Try again in a few minutes, and contact {SUPPORT} if it keeps "
                                   "happening.", public=True),
    "signup_closed": Entry(404, "Sign-up closed", f"Sign-up is not open right now. Contact {SUPPORT} to get an "
                           "account.", public=True),
    "signup_failed": Entry(502, "Account not created", "Your account could not be created right now. Try again in a "
                           f"few minutes, and contact {SUPPORT} if it keeps happening.", public=True),
    # Operator billing
    "billing_not_configured": Entry(503, "Payments not set up", "Payments are not set up on this control plane. Add "
                                    "the payment provider key to its settings, then try again."),
    "billing_sync_failed": Entry(502, "Sync failed", "The payment provider did not accept the plan sync. Check the "
                                 "payment provider key, then sync again."),
    "overage_failed": Entry(502, "Usage not billed", "The payment provider did not accept the usage charge. Try again "
                            "in a minute: trying again never charges twice."),
    "overage_no_subscription": Entry(409, "No subscription", "This organization has no subscription, so usage cannot "
                                     "go on its invoice. Make a manual invoice instead."),
    "overage_nothing": Entry(400, "Nothing to bill", "There is no priced usage in {month}, so nothing was added to the "
                             "invoice. Check the plan's price per 1,000 searches if you expected a charge."),
    "overage_done": Entry(409, "Already billed", "The usage for {month} is already on an invoice. Nothing more was "
                          "added."),
    "invoice_child": Entry(409, "Billed above", "This organization is billed on the invoice of the organization above "
                           "it. Make the invoice there."),
    "invoice_subscribed": Entry(409, "Billed by subscription", "This organization pays by subscription, so its "
                                "invoices are made automatically. No manual invoice is needed."),
    "invoice_done": Entry(409, "Already invoiced", "The month {month} is already invoiced. Open the invoice from the "
                          "Billing page."),
    "invoice_nothing": Entry(400, "Nothing to invoice", "There is nothing to invoice for {month}, because the plan is "
                             "free and no usage is priced. No invoice is needed."),
    "invoice_failed": Entry(502, "Invoice not made", "The payment provider did not accept the invoice, so no "
                            "invoice was sent. Try again in a minute."),
    # Payment events: the payment provider reads these and sends the event again after a failure
    "webhook_too_large": Entry(413, "Event too large", "The event is larger than the control plane accepts, so it was "
                               "not read. Check that the endpoint receives only payment events."),
    "webhook_not_configured": Entry(400, "Payments not set up", "Payments are not set up on this control plane, so "
                                    "the event was not applied. Set up payments, or remove the endpoint."),
    "webhook_signature": Entry(400, "Signature not valid", "The event's signature does not match the secret this "
                               "control plane holds. Sync payments again to renew the endpoint."),
    "webhook_mode": Entry(400, "Wrong payment mode", "The event comes from the other payment mode, test or live, and "
                          "was not applied. Point the endpoint at the matching control plane."),
    "webhook_retry": Entry(500, "Event not applied", "The event was not applied, and nothing was changed. It is "
                           "applied when it is sent again."),
    # Mail
    "mail_not_configured": Entry(502, "Mail not set up", "Mail is not set up, so the message was not sent. Add the "
                                 "mail service key to the control plane's settings, then send a test."),
    "mail_unreachable": Entry(502, "Mail service not reachable", "The mail service could not be reached, so the "
                              "message was not sent. Check the control plane's network access, then send a test."),
    "mail_key_refused": Entry(502, "Mail key refused", "The mail service did not accept the control plane's key, so "
                              "the message was not sent. Check the mail settings, then send a test."),
    "mail_sender_unverified": Entry(502, "Sender not verified", "The sender's domain is not verified with the mail "
                                    "service, so the message was not sent. Verify the domain, then send a test."),
    "mail_busy": Entry(502, "Mail slowed down", "The mail service is limiting how fast mail goes out, so the message "
                       "was not sent. Send it again in a minute."),
    "mail_refused": Entry(502, "Mail refused", "The mail service refused the message, so it was not sent. Check the "
                          "sender address and the mail settings, then send a test."),
    "mail_server_failed": Entry(502, "Mail not sent", "The mail server did not take the message, so it was not sent. "
                                "Check the mail server settings on the Mail page, then send a test."),
    "mail_template_broken": Entry(502, "Template not filled in", "The {template} template could not be filled in, "
                                  "so the message was not sent. Check the control plane's logs for the missing value."),
    "mail_address": Entry(400, "Address not valid", "{to} is not an email address. Check the address and try again."),
    "mail_status_unknown": Entry(502, "Delivery unknown", "The mail service could not say what happened to this "
                                 "message. Try again in a minute."),
    # The user directory
    "directory_unreachable": Entry(502, "Directory not reachable", "The control plane could not reach the user "
                                   "directory. Check that it is running and that its address is correct, then try "
                                   "again."),
    "directory_denied": Entry(502, "Directory refused access", "The user directory did not accept the control "
                              "plane's credentials. Check the client set up for the control plane, then try again."),
    "directory_not_found": Entry(502, "Not in the directory", "The user directory could not find what was asked for. "
                                 "Refresh the page and try again."),
    "directory_error": Entry(502, "Directory problem", "The user directory had a problem. Try again in a minute, and "
                             "check its logs if it keeps happening."),
    "directory_refused": Entry(502, "Directory refused", "The user directory refused the request. Check its logs for "
                               "the reason, then try again."),
    "directory_agents_denied": Entry(502, "Agents not listed", "The user directory does not let the control plane "
                                     "list agents. Allow its client to read agents, then refresh."),
    # Gateways: {who} is the gateway, by name, and {doing} what it was asked to do
    "gateway_unreachable": Entry(502, "Gateway not reachable", "The control plane could not reach {who}. Check that "
                                 "the gateway is running and that its address is correct, then try again.",
                                 customer=DOWN),
    "gateway_timeout": Entry(504, "Gateway too slow", "{who} did not answer in time while {doing}. Nothing was "
                             "changed, so try again in a minute.", customer=DOWN),
    "gateway_timeout_change": Entry(504, "Gateway too slow", "{who} did not answer in time while {doing}. Check the "
                                    "current status before you try again, as the change could already be done.",
                                    customer=SLOW_CHANGE),
    "gateway_credentials": Entry(502, "Gateway refused access", "{who} did not accept the control plane's "
                                 "credentials. Check that the secret saved here matches the gateway's control secret.",
                                 customer=DOWN),
    "gateway_not_found": Entry(404, "Not on the gateway", "{who} could not find what was asked for while {doing}. "
                               "Refresh the page to see the current state.",
                               customer=("Not found", "This was not found. Refresh the page and try again.")),
    "gateway_conflict": Entry(409, "Gateway refused the change", "{who} refused the change because it conflicts with "
                              "what it holds now. Refresh the page and try again.",
                              customer=("Changed meanwhile", "This changed while you were working. Refresh the page "
                                        "and try again.")),
    "gateway_invalid": Entry(422, "Gateway refused the input", "{who} did not accept the {field}. Check the value and "
                             "try again.", customer=("Check your input", "Some details were not accepted. Check them "
                                                     "and try again.")),
    "gateway_busy": Entry(429, "Gateway busy", "{who} is handling too many requests. Wait a minute and try again.",
                          customer=DOWN),
    "gateway_error": Entry(502, "Gateway problem", "{who} had a problem while {doing}. Try again in a minute, and "
                           "check the gateway's logs if it keeps happening.", customer=DOWN),
    "gateway_refused": Entry(502, "Gateway refused", "{who} refused the request while {doing}. Check the gateway's "
                             "logs for the reason, then try again.", customer=DOWN),
    "gateway_unreadable": Entry(502, "Reply not readable", "{who} sent a reply the control plane could not read. "
                                "Check that the saved address points to the gateway.", customer=DOWN),
    "gateway_secret_locked": Entry(503, "Secret locked", "The saved secret of {who} is encrypted, and the key that "
                                   "opens it is not set. Set the encryption key on the control plane and restart it."),
    "gateway_secret_mismatch": Entry(503, "Secret locked", "The encryption key on the control plane does not open the "
                                     "saved secret of {who}. Set the key it was saved with, or save the secret again."),
    "gateway_agents_unreadable": Entry(502, "Agents not readable", "{who} sent an agent list the control plane could "
                                       "not read. Update the gateway, then refresh."),
    "gateway_tenants_unreadable": Entry(502, "Tenants not readable", "{who} sent a tenant list the control plane "
                                        "could not read. Update the gateway, then refresh."),
    "job_lost": Entry(404, "Job lost", "The gateway no longer knows this job, so its result is unknown. Check the "
                      "module on the Modules page before you try again."),
    "job_failed": Entry(502, "Module job failed", "{doing} {module} did not finish on {who}. Check the gateway's "
                        "logs for the reason, then try again."),
    # Anything else
    "unexpected": Entry(500, "Something went wrong", "Something went wrong on our side. Try again in a minute, and "
                        "check the control plane's logs for the request ID if it keeps happening.",
                        customer=("Something went wrong", "Something went wrong on our side. Try again in a minute, "
                                  f"and contact {SUPPORT} with the request ID if it keeps happening.")),
}

# The agent sync's state as the Agents page says it: a short line of six to eight words
AGENT_SYNC = {
    "pending": "Gateway agents sync on the next poll",
    "synced": "Gateway agents are kept in the directory",
    "read-only": "Directory refuses agent changes. Allow them to sync.",
    "error": "Directory not reachable. Agents sync on next poll.",
}

# What a gateway was asked to do, by method and path, for the sentence that says what failed
DOING = (
    ("GET", r"/manifest", "checking its status"),
    ("POST", r"/connect", "connecting to the control plane"),
    ("DELETE", r"/connect", "disconnecting from the control plane"),
    ("GET", r"/usage", "reading usage"),
    ("GET", r"/tenants", "reading its tenants"),
    ("GET", r"/agents", "reading its agents"),
    ("GET", r"/orgs/[^/]+/usage", "reading the organization's usage"),
    ("POST", r"/orgs/[^/]+/tokens", "creating a token"),
    ("PUT", r"/orgs/[^/]+", "syncing the organization"),
    ("DELETE", r"/orgs/[^/]+", "deleting the organization"),
    ("GET", r"/modules", "listing its modules"),
    ("GET", r"/modules/jobs/[^/]+", "checking the module job"),
    ("POST", r"/modules/install", "installing the module"),
    ("POST", r"/modules/update", "updating the module"),
    ("POST", r"/modules/uninstall", "removing the module"),
    ("GET", r"/intelligence", "reading its intelligence settings"),
    ("PUT", r"/intelligence/features", "saving the intelligence features"),
    ("PUT", r"/intelligence/policies", "saving the intelligence policies"),
    ("GET", r"/people/[^/]+", "looking up a person"),
    ("DELETE", r"/people/[^/]+", "deleting a person"),
)
JOB_DOING = {"install": "Installing", "update": "Updating", "uninstall": "Removing"}
FIELDS = {"tenant_id": "handle", "org_id": "handle", "gateway_id": "handle", "id": "handle", "plan_id": "plan",
          "url": "address", "to": "email address", "email": "email address", "subject": "token name",
          "confirm": "confirmation", "return_to": "return page", "searches_per_1k_cents": "price per 1,000 searches",
          "extra": "module name", "intelligence_features": "intelligence features"}
CUSTOMER_PATHS = ("/api/account", "/api/public", "/auth/")


class Refusal(HTTPException):
    """An HTTP error with its code and title, so every reply carries the same three parts."""

    def __init__(self, code: str, status: int | None = None, headers: dict | None = None, **values):
        entry = ENTRIES[code]
        super().__init__(status or entry.status, text(code, **values), headers)
        self.code, self.values = code, values


def who(name: str | None) -> str:
    """A gateway as a sentence names it: by its name, with the word gateway unless the name says it."""
    name = (name or "").strip()
    if not name:
        return "the gateway"
    return name if "gateway" in name.lower() else f"the gateway {name}"


def sentence(value: str) -> str:
    return value[:1].upper() + value[1:]


def text(code: str, customer: bool = False, **values) -> str:
    """The message for a situation, filled in; a customer reads the customer's own text where there is one."""
    entry = ENTRIES[code]
    body = entry.customer[1] if customer and entry.customer else entry.text
    return sentence(body.format_map({"who": "the gateway", "doing": "working", "field": "values sent", **values}))


def title(code: str, customer: bool = False) -> str:
    entry = ENTRIES[code]
    return entry.customer[0] if customer and entry.customer else entry.title


def plural(count: int, one: str, many: str) -> str:
    return f"{count:,} {one if count == 1 else many}"


def doing(method: str, path: str) -> str:
    return next((what for m, rule, what in DOING if m == method and re.fullmatch(rule, path)), "handling the request")


def field_name(loc) -> str:
    """A field as a person calls it, from where a validator found the problem."""
    names = [str(part) for part in (loc or ()) if isinstance(part, str) and part not in ("body", "query", "path")]
    if not names:
        return ""
    return FIELDS.get(names[-1], names[-1].replace("_", " "))


def gateway_code(status: int | None, changes: bool) -> str:
    """The situation for a gateway that failed: no answer (None), or the status it answered with."""
    if status is None:
        return "gateway_timeout_change" if changes else "gateway_timeout"
    return {401: "gateway_credentials", 403: "gateway_credentials", 404: "gateway_not_found", 409: "gateway_conflict",
            400: "gateway_invalid", 422: "gateway_invalid", 429: "gateway_busy"}.get(
        status, "gateway_error" if status >= 500 else "gateway_refused")


def invalid(errors: list[dict]) -> tuple[str, dict]:
    """The first validation error as a situation and its values."""
    first = errors[0] if errors else {}
    field, kind = field_name(first.get("loc")), str(first.get("type", ""))
    if not field:
        return "empty_request", {}
    if kind == "missing":
        return "missing_field", {"field": field}
    if kind == "string_too_short" and (size := (first.get("ctx") or {}).get("min_length")):
        return "short_field", {"field": field, "size": size}
    if kind == "string_too_long" and (size := (first.get("ctx") or {}).get("max_length")):
        return "long_field", {"field": field, "size": size}
    return "invalid_field", {"field": field}


def failure(e: Exception, fallback: str, **values) -> dict:
    """What a page keeps of a failure it shows in place: the sentence and its title, never the raw error."""
    code = getattr(e, "code", None)
    if code in ENTRIES:
        return {"error": getattr(e, "detail", None) or text(code, **values), "error_title": title(code)}
    return {"error": text(fallback, **values), "error_title": title(fallback)}


def customer_path(path: str) -> bool:
    return path.startswith(CUSTOMER_PATHS)


def request_id() -> str:
    return "req_" + os.urandom(6).hex()


def problem(code: str, path: str = "", status: int | None = None, headers: dict | None = None,
            rid: str | None = None, **values) -> JSONResponse:
    """The error reply: the sentence as `detail`, with its code, its title and, for a fault, a request ID."""
    customer = customer_path(path)
    status = status or ENTRIES[code].status
    body = {"detail": text(code, customer, **values), "code": code, "title": title(code, customer)}
    if status >= 500:
        body["request_id"] = rid or request_id()
    return JSONResponse(body, status_code=status, headers=headers)
