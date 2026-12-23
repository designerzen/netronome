// src/timer-event-types.ts
var CMD_INITIALISE = "init";
var CMD_START = "start";
var CMD_STOP = "stop";
var CMD_UPDATE = "update";
var CMD_TERMINATE = "terminate";
var EVENT_READY = "ready";
var EVENT_STARTING = "starting";
var EVENT_STOPPING = "stopping";
var EVENT_TICK = "tick";
var EVENT_CORRECTED = "corrected";
// \0@oxc-project+runtime@0.163.0/helpers/esm/checkPrivateRedeclaration.js
function _checkPrivateRedeclaration(e, t) {
	if (t.has(e)) throw new TypeError("Cannot initialize the same private elements twice on an object");
}
// \0@oxc-project+runtime@0.163.0/helpers/esm/classPrivateFieldInitSpec.js
function _classPrivateFieldInitSpec(e, t, a) {
	_checkPrivateRedeclaration(e, t), t.set(e, a);
}
// \0@oxc-project+runtime@0.163.0/helpers/esm/assertClassBrand.js
function _assertClassBrand(e, t, n) {
	if ("function" == typeof e ? e === t : e.has(t)) return arguments.length < 3 ? t : n;
	throw new TypeError("Private element is not present on this object");
}
// \0@oxc-project+runtime@0.163.0/helpers/esm/classPrivateFieldGet2.js
function _classPrivateFieldGet2(s, a) {
	return s.get(_assertClassBrand(s, a));
}
// \0@oxc-project+runtime@0.163.0/helpers/esm/classPrivateFieldSet2.js
function _classPrivateFieldSet2(s, a, r) {
	return s.set(_assertClassBrand(s, a), r), r;
}
export { _checkPrivateRedeclaration as a, CMD_STOP as c, EVENT_CORRECTED as d, EVENT_READY as f, EVENT_TICK as h, _classPrivateFieldInitSpec as i, CMD_TERMINATE as l, EVENT_STOPPING as m, _classPrivateFieldGet2 as n, CMD_INITIALISE as o, EVENT_STARTING as p, _assertClassBrand as r, CMD_START as s, _classPrivateFieldSet2 as t, CMD_UPDATE as u };

//# sourceMappingURL=classPrivateFieldSet2.js.map