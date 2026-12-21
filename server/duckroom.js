// Duck Attack! room: Bear Attack!'s room (server-authoritative, 40 Hz physics, 20 snapshots/s)
// running shared/duck.js instead: a rim you can't fall over, one more duck every round.
"use strict";
const { BearRoom }=require("./bearroom");
const DUCK=require("../shared/duck.js");

class DuckRoom extends BearRoom {}
DuckRoom.KIND="duck";
DuckRoom.Game=DUCK.Game;
module.exports={ DuckRoom };
