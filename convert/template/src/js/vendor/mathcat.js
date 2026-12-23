/*! MathCAT and MathCATForJS, https://github.com/daisy/MathCAT
MIT License

Copyright (c) 2026 DAISY Consortium

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/diplomat-runtime.mjs
var internalConstructor = /* @__PURE__ */ Symbol("constructor");
function readString8(wasm2, ptr, len) {
  const buf = new Uint8Array(wasm2.memory.buffer, ptr, len);
  return new TextDecoder("utf-8").decode(buf);
}
function ptrRead(wasm2, ptr) {
  return new Uint32Array(wasm2.memory.buffer, ptr, 1)[0];
}
function resultFlag(wasm2, ptr, offset) {
  return new Uint8Array(wasm2.memory.buffer, ptr + offset, 1)[0];
}
function writeToArrayBuffer(arrayBuffer, offset, value, typedArrayKind) {
  let buffer = new typedArrayKind(arrayBuffer, offset);
  buffer[0] = value;
}
var DiplomatBuf = class _DiplomatBuf {
  static str8 = (wasm2, string) => {
    var utf8Length = 0;
    for (const codepointString of string) {
      let codepoint = codepointString.codePointAt(0);
      if (codepoint < 128) {
        utf8Length += 1;
      } else if (codepoint < 2048) {
        utf8Length += 2;
      } else if (codepoint < 65536) {
        utf8Length += 3;
      } else {
        utf8Length += 4;
      }
    }
    const ptr = wasm2.diplomat_alloc(utf8Length, 1);
    const result = new TextEncoder().encodeInto(string, new Uint8Array(wasm2.memory.buffer, ptr, utf8Length));
    console.assert(string.length === result.read && utf8Length === result.written, "UTF-8 write error");
    return new _DiplomatBuf(ptr, utf8Length, () => wasm2.diplomat_free(ptr, utf8Length, 1));
  };
  static str16 = (wasm2, string) => {
    const byteLength = string.length * 2;
    const ptr = wasm2.diplomat_alloc(byteLength, 2);
    const destination = new Uint16Array(wasm2.memory.buffer, ptr, string.length);
    for (let i = 0; i < string.length; i++) {
      destination[i] = string.charCodeAt(i);
    }
    return new _DiplomatBuf(ptr, string.length, () => wasm2.diplomat_free(ptr, byteLength, 2));
  };
  static sliceWrapper = (wasm2, buf) => {
    const ptr = wasm2.diplomat_alloc(8, 4);
    let dst = new Uint32Array(wasm2.memory.buffer, ptr, 2);
    dst[0] = buf.ptr;
    dst[1] = buf.size;
    return new _DiplomatBuf(ptr, 8, () => {
      wasm2.diplomat_free(ptr, 8, 4);
      buf.free();
    });
  };
  static slice = (wasm2, list, rustType) => {
    const elementSize = rustType === "u8" || rustType === "i8" || rustType === "boolean" ? 1 : rustType === "u16" || rustType === "i16" ? 2 : rustType === "u64" || rustType === "i64" || rustType === "f64" ? 8 : 4;
    const byteLength = list.length * elementSize;
    const ptr = wasm2.diplomat_alloc(byteLength, elementSize);
    const destination = rustType === "u8" || rustType === "boolean" ? new Uint8Array(wasm2.memory.buffer, ptr, list.length) : rustType === "i8" ? new Int8Array(wasm2.memory.buffer, ptr, list.length) : rustType === "u16" ? new Uint16Array(wasm2.memory.buffer, ptr, list.length) : rustType === "i16" ? new Int16Array(wasm2.memory.buffer, ptr, list.length) : rustType === "i32" ? new Int32Array(wasm2.memory.buffer, ptr, list.length) : rustType === "u64" ? new BigUint64Array(wasm2.memory.buffer, ptr, list.length) : rustType === "i64" ? new BigInt64Array(wasm2.memory.buffer, ptr, list.length) : rustType === "f32" ? new Float32Array(wasm2.memory.buffer, ptr, list.length) : rustType === "f64" ? new Float64Array(wasm2.memory.buffer, ptr, list.length) : new Uint32Array(wasm2.memory.buffer, ptr, list.length);
    destination.set(list);
    return new _DiplomatBuf(ptr, list.length, () => wasm2.diplomat_free(ptr, byteLength, elementSize));
  };
  static strs = (wasm2, strings, encoding) => {
    let encodeStr = encoding === "string16" ? _DiplomatBuf.str16 : _DiplomatBuf.str8;
    const byteLength = strings.length * 4 * 2;
    const ptr = wasm2.diplomat_alloc(byteLength, 4);
    const destination = new Uint32Array(wasm2.memory.buffer, ptr, byteLength);
    const stringsAlloc = [];
    for (let i = 0; i < strings.length; i++) {
      stringsAlloc.push(encodeStr(wasm2, strings[i]));
      destination[2 * i] = stringsAlloc[i].ptr;
      destination[2 * i + 1] = stringsAlloc[i].size;
    }
    return new _DiplomatBuf(ptr, strings.length, () => {
      wasm2.diplomat_free(ptr, byteLength, 4);
      for (let i = 0; i < stringsAlloc.length; i++) {
        stringsAlloc[i].free();
      }
    });
  };
  static struct = (wasm2, size, align) => {
    const ptr = wasm2.diplomat_alloc(size, align);
    return new _DiplomatBuf(ptr, size, () => {
      wasm2.diplomat_free(ptr, size, align);
    });
  };
  /**
   * Generated code calls one of methods these for each allocation, to either
   * free directly after the FFI call, to leak (to create a &'static), or to
   * register the buffer with the garbage collector (to create a &'a).
   */
  free;
  constructor(ptr, size, free) {
    this.ptr = ptr;
    this.size = size;
    this.free = free;
    this.leak = () => {
    };
    this.releaseToGarbageCollector = () => DiplomatBufferFinalizer.register(this, () => this.free());
  }
  splat() {
    return [this.ptr, this.size];
  }
  /**
   * Write the (ptr, len) pair to an array buffer at byte offset `offset`
   */
  writePtrLenToArrayBuffer(arrayBuffer, offset) {
    writeToArrayBuffer(arrayBuffer, offset, this.ptr, Uint32Array);
    writeToArrayBuffer(arrayBuffer, offset + 4, this.size, Uint32Array);
  }
};
var DiplomatWriteBuf = class {
  leak;
  #wasm;
  #buffer;
  constructor(wasm2) {
    this.#wasm = wasm2;
    this.#buffer = this.#wasm.diplomat_buffer_write_create(0);
    this.leak = () => {
    };
  }
  free() {
    this.#wasm.diplomat_buffer_write_destroy(this.#buffer);
  }
  releaseToGarbageCollector() {
    DiplomatBufferFinalizer.register(this, () => this.free());
  }
  readString8() {
    return readString8(this.#wasm, this.ptr, this.size);
  }
  get buffer() {
    return this.#buffer;
  }
  get ptr() {
    return this.#wasm.diplomat_buffer_write_get_bytes(this.#buffer);
  }
  get size() {
    return this.#wasm.diplomat_buffer_write_len(this.#buffer);
  }
};
var DiplomatReceiveBuf = class {
  #wasm;
  #size;
  #align;
  #hasResult;
  #buffer;
  constructor(wasm2, size, align, hasResult) {
    this.#wasm = wasm2;
    this.#size = size;
    this.#align = align;
    this.#hasResult = hasResult;
    this.#buffer = this.#wasm.diplomat_alloc(this.#size, this.#align);
    this.leak = () => {
    };
  }
  free() {
    this.#wasm.diplomat_free(this.#buffer, this.#size, this.#align);
  }
  get buffer() {
    return this.#buffer;
  }
  /**
   * Only for when a DiplomatReceiveBuf is allocating a buffer for an `Option<>` or a `Result<>` type.
   *
   * This just checks the last byte for a successful result (assuming that Rust's compiler does not change).
   */
  get resultFlag() {
    if (this.#hasResult) {
      return resultFlag(this.#wasm, this.#buffer, this.#size - 1);
    } else {
      return true;
    }
  }
};
var CleanupArena = class _CleanupArena {
  #items = [];
  constructor() {
  }
  /**
   * When this arena is freed, call .free() on the given item.
   * @param {DiplomatBuf} item
   * @returns {DiplomatBuf}
   */
  alloc(item) {
    this.#items.push(item);
    return item;
  }
  /**
   * Create a new CleanupArena, append it to any edge arrays passed down, and return it.
   * @param {Array} edgeArrays
   * @returns {CleanupArena}
   */
  static createWith(...edgeArrays) {
    let self = new _CleanupArena();
    for (let edgeArray of edgeArrays) {
      if (edgeArray != null) {
        edgeArray.push(self);
      }
    }
    DiplomatBufferFinalizer.register(self, () => self.free());
    return self;
  }
  /**
   * If given edge arrays, create a new CleanupArena, append it to any edge arrays passed down, and return it.
   * Else return the function-local cleanup arena
   * @param {CleanupArena} functionCleanupArena
   * @param {Array} edgeArrays
   * @returns {DiplomatBuf}
   */
  static maybeCreateWith(functionCleanupArena, ...edgeArrays) {
    if (edgeArrays.length > 0) {
      return _CleanupArena.createWith(...edgeArrays);
    } else {
      return functionCleanupArena;
    }
  }
  free() {
    this.#items.forEach((i) => {
      i.free();
    });
    this.#items.length = 0;
  }
};
var DiplomatBufferFinalizer = new FinalizationRegistry((free) => free());
var FunctionParamAllocator = class {
  #ptr = 0;
  #capacity = 0;
  /**
   * A stack of pointers to Rust types allocated with {@link alloc}.
   * The stack is popped with {@link get}, returning the most recently allocated pointer.
   * Note that this does NOT clear allocated memory, this must be done with {@link clean}.
   * Each pointer is guaranteed to be within the bounds of #ptr.
   *
   */
  #allocated = [];
  /**
   * The size of everything currently allocated.
   * The size is only reset with {@link clean}.
   */
  #currentPtr = 0;
  /**
   * Reserve {@link #ptr} with a specific capacity.
   * @param {WebAssembly.Module} wasm Web assembly module to allocate into.
   * @param {number} capacity How large, in bytes, the buffer should be.
   */
  reserve(symbol, wasm2, capacity) {
    if (symbol !== internalConstructor) {
      throw new Error(".reserve should only be called internally.");
    }
    if (this.#ptr !== 0) {
      if (this.#currentPtr > 0) {
        throw new Error("Cannot reserve additional space if memory has already been allocated! .clear() must be called.");
      } else {
        wasm2.diplomat_free(this.#ptr, this.#capacity, 1);
      }
    }
    this.#capacity = capacity;
    this.#ptr = wasm2.diplomat_alloc(this.#capacity, 1);
  }
  /**
   * Reserves part of {@link #ptr} to be used for allocating function parameters on the stack to Rust memory.
   * @param {number} size The size of the buffer to reserve
   * @returns A pointer to what was just reserved.
   */
  alloc(size) {
    if (this.#currentPtr + size > this.#capacity) {
      throw new Error(`Could not allocate size ${this.#currentPtr} + ${size} > ${this.#capacity}. Please consider adjusting reserve()`);
    }
    this.#allocated.push(this.#ptr + this.#currentPtr);
    this.#currentPtr += size;
    return this.#ptr + (this.#currentPtr - size);
  }
  /**
   * Pops the most recently allocated pointer on the stack.
   * @returns The most recently allocated pointer on the stack.
   */
  pop() {
    return this.#allocated.pop();
  }
  /**
   * Free up memory on the buffer.
   */
  clean() {
    this.#currentPtr = 0;
    this.#allocated = [];
  }
};
var FUNCTION_PARAM_ALLOC = new FunctionParamAllocator();

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/diplomat-wasm.mjs
var wasm;
var unused = () => 0;
var imports = {
  __wbindgen_placeholder__: { __wbindgen_describe: unused },
  __wbindgen_externref_xform__: { __wbindgen_externref_statics_end: unused, __wbindgen_externref_table_set_null: unused, __wbindgen_externref_table_grow: unused },
  env: {
    diplomat_console_debug_js(ptr, len) {
      console.debug(readString8(wasm, ptr, len));
    },
    diplomat_console_error_js(ptr, len) {
      console.error(readString8(wasm, ptr, len));
    },
    diplomat_console_info_js(ptr, len) {
      console.info(readString8(wasm, ptr, len));
    },
    diplomat_console_log_js(ptr, len) {
      console.log(readString8(wasm, ptr, len));
    },
    diplomat_console_warn_js(ptr, len) {
      console.warn(readString8(wasm, ptr, len));
    },
    diplomat_throw_error_js(ptr, len) {
      throw new Error(readString8(wasm, ptr, len));
    }
  }
};
async function init(bytes) {
  wasm = (await WebAssembly.instantiate(bytes, imports)).instance.exports;
  wasm.diplomat_init();
}

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/BraillePosition.mjs
var BraillePosition = class _BraillePosition {
  #start;
  get start() {
    return this.#start;
  }
  set start(value) {
    this.#start = value;
  }
  #end;
  get end() {
    return this.#end;
  }
  set end(value) {
    this.#end = value;
  }
  /** @internal */
  static fromFields(structObj) {
    return new _BraillePosition(structObj);
  }
  #internalConstructor(structObj) {
    if (typeof structObj !== "object") {
      throw new Error("BraillePosition's constructor takes an object of BraillePosition's fields.");
    }
    if ("start" in structObj) {
      this.#start = structObj.start;
    } else {
      throw new Error("Missing required field start.");
    }
    if ("end" in structObj) {
      this.#end = structObj.end;
    } else {
      throw new Error("Missing required field end.");
    }
    return this;
  }
  // Return this struct in FFI function friendly format.
  // Returns an array that can be expanded with spread syntax (...)
  _intoFFI(dst, functionCleanupArena, appendArrayMap) {
    this._writeToArrayBuffer(wasm.memory.buffer, dst, functionCleanupArena, appendArrayMap);
    return dst;
  }
  static get _sizeBytes() {
    return 8;
  }
  /// Currently unused, we may want to use later on though:
  static get _sizeAlign() {
    return 4;
  }
  static _fromSuppliedValue(internalConstructor2, obj) {
    if (internalConstructor2 !== internalConstructor) {
      throw new Error("_fromSuppliedValue cannot be called externally.");
    }
    if (obj instanceof _BraillePosition) {
      return obj;
    }
    return _BraillePosition.fromFields(obj);
  }
  _writeToArrayBuffer(arrayBuffer, offset, functionCleanupArena, appendArrayMap) {
    writeToArrayBuffer(arrayBuffer, offset + 0, this.#start, Uint32Array);
    writeToArrayBuffer(arrayBuffer, offset + 4, this.#end, Uint32Array);
  }
  // This struct contains borrowed fields, so this takes in a list of
  // "edges" corresponding to where each lifetime's data may have been borrowed from
  // and passes it down to individual fields containing the borrow.
  // This method does not attempt to handle any dependencies between lifetimes, the caller
  // should handle this when constructing edge arrays.
  static _fromFFI(internalConstructor2, ptr) {
    if (internalConstructor2 !== internalConstructor) {
      throw new Error("BraillePosition._fromFFI is not meant to be called externally. Please use the default constructor.");
    }
    let structObj = {};
    const startDeref = new Uint32Array(wasm.memory.buffer, ptr, 1)[0];
    structObj.start = startDeref;
    const endDeref = new Uint32Array(wasm.memory.buffer, ptr + 4, 1)[0];
    structObj.end = endDeref;
    return new _BraillePosition(structObj);
  }
  constructor(structObj) {
    return this.#internalConstructor(...arguments);
  }
};

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/MathCatError.mjs
var MathCatError_box_destroy_registry = new FinalizationRegistry((ptr) => {
  wasm.MathCatError_destroy(ptr);
});
var MathCatError = class {
  // Internal ptr reference:
  #ptr = null;
  // Lifetimes are only to keep dependencies alive.
  // Since JS won't garbage collect until there are no incoming edges.
  #selfEdge = [];
  #internalConstructor(symbol, ptr, selfEdge) {
    if (symbol !== internalConstructor) {
      console.error("MathCatError is an Opaque type. You cannot call its constructor.");
      return;
    }
    this.#ptr = ptr;
    this.#selfEdge = selfEdge;
    if (this.#selfEdge.length === 0) {
      MathCatError_box_destroy_registry.register(this, this.#ptr);
    }
    return this;
  }
  /** @internal */
  get ffiValue() {
    return this.#ptr;
  }
  messageWrite() {
    const write = new DiplomatWriteBuf(wasm);
    wasm.MathCatError_message_write(this.ffiValue, write.buffer);
    try {
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      write.free();
    }
  }
  constructor(symbol, ptr, selfEdge) {
    return this.#internalConstructor(...arguments);
  }
};

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/MathCatStringList.mjs
var MathCatStringList_box_destroy_registry = new FinalizationRegistry((ptr) => {
  wasm.MathCatStringList_destroy(ptr);
});
var MathCatStringList = class {
  // Internal ptr reference:
  #ptr = null;
  // Lifetimes are only to keep dependencies alive.
  // Since JS won't garbage collect until there are no incoming edges.
  #selfEdge = [];
  #internalConstructor(symbol, ptr, selfEdge) {
    if (symbol !== internalConstructor) {
      console.error("MathCatStringList is an Opaque type. You cannot call its constructor.");
      return;
    }
    this.#ptr = ptr;
    this.#selfEdge = selfEdge;
    if (this.#selfEdge.length === 0) {
      MathCatStringList_box_destroy_registry.register(this, this.#ptr);
    }
    return this;
  }
  /** @internal */
  get ffiValue() {
    return this.#ptr;
  }
  len() {
    const result = wasm.MathCatStringList_len(this.ffiValue);
    try {
      return result;
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
    }
  }
  isEmpty() {
    const result = wasm.MathCatStringList_is_empty(this.ffiValue);
    try {
      return result;
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
    }
  }
  /**
   * Writes the string at `index` into `write`; returns `false` if `index` is out of range.
   */
  get(index) {
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCatStringList_get(this.ffiValue, index, write.buffer);
    try {
      return result === 0 ? null : write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      write.free();
    }
  }
  constructor(symbol, ptr, selfEdge) {
    return this.#internalConstructor(...arguments);
  }
};

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/MathCatNavigationHighlight.mjs
var MathCatNavigationHighlight_box_destroy_registry = new FinalizationRegistry((ptr) => {
  wasm.MathCatNavigationHighlight_destroy(ptr);
});
var MathCatNavigationHighlight = class {
  // Internal ptr reference:
  #ptr = null;
  // Lifetimes are only to keep dependencies alive.
  // Since JS won't garbage collect until there are no incoming edges.
  #selfEdge = [];
  #internalConstructor(symbol, ptr, selfEdge) {
    if (symbol !== internalConstructor) {
      console.error("MathCatNavigationHighlight is an Opaque type. You cannot call its constructor.");
      return;
    }
    this.#ptr = ptr;
    this.#selfEdge = selfEdge;
    if (this.#selfEdge.length === 0) {
      MathCatNavigationHighlight_box_destroy_registry.register(this, this.#ptr);
    }
    return this;
  }
  /** @internal */
  get ffiValue() {
    return this.#ptr;
  }
  ids() {
    const result = wasm.MathCatNavigationHighlight_ids(this.ffiValue);
    try {
      return new MathCatStringList(internalConstructor, result, []);
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
    }
  }
  character() {
    const result = wasm.MathCatNavigationHighlight_character(this.ffiValue);
    try {
      return result;
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
    }
  }
  constructor(symbol, ptr, selfEdge) {
    return this.#internalConstructor(...arguments);
  }
};

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/bindings/MathCat.mjs
var MathCat_box_destroy_registry = new FinalizationRegistry((ptr) => {
  wasm.MathCat_destroy(ptr);
});
var MathCat = class {
  // Internal ptr reference:
  #ptr = null;
  // Lifetimes are only to keep dependencies alive.
  // Since JS won't garbage collect until there are no incoming edges.
  #selfEdge = [];
  #internalConstructor(symbol, ptr, selfEdge) {
    if (symbol !== internalConstructor) {
      console.error("MathCat is an Opaque type. You cannot call its constructor.");
      return;
    }
    this.#ptr = ptr;
    this.#selfEdge = selfEdge;
    if (this.#selfEdge.length === 0) {
      MathCat_box_destroy_registry.register(this, this.#ptr);
    }
    return this;
  }
  /** @internal */
  get ffiValue() {
    return this.#ptr;
  }
  static setRulesDir(dir) {
    let functionCleanupArena = new CleanupArena();
    const dirSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, dir)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_set_rules_dir(diplomatReceive.buffer, dirSlice.ptr);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
    }
  }
  static getVersion() {
    const write = new DiplomatWriteBuf(wasm);
    wasm.MathCat_get_version(write.buffer);
    try {
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      write.free();
    }
  }
  static setMathml(mathmlStr) {
    let functionCleanupArena = new CleanupArena();
    const mathmlStrSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, mathmlStr)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_set_mathml(diplomatReceive.buffer, mathmlStrSlice.ptr, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
      write.free();
    }
  }
  static getSpokenText() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_get_spoken_text(diplomatReceive.buffer, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
      write.free();
    }
  }
  static getOverviewText() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_get_overview_text(diplomatReceive.buffer, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
      write.free();
    }
  }
  static getPreference(name) {
    let functionCleanupArena = new CleanupArena();
    const nameSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, name)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_get_preference(diplomatReceive.buffer, nameSlice.ptr, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
      write.free();
    }
  }
  static setPreference(name, value) {
    let functionCleanupArena = new CleanupArena();
    const nameSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, name)));
    const valueSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, value)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_set_preference(diplomatReceive.buffer, nameSlice.ptr, valueSlice.ptr);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
    }
  }
  static getBraille(navNodeId) {
    let functionCleanupArena = new CleanupArena();
    const navNodeIdSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, navNodeId)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_get_braille(diplomatReceive.buffer, navNodeIdSlice.ptr, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
      write.free();
    }
  }
  static getNavigationBraille() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_get_navigation_braille(diplomatReceive.buffer, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
      write.free();
    }
  }
  static doNavigateKeypress(key, shiftKey, controlKey, altKey, metaKey) {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_do_navigate_keypress(diplomatReceive.buffer, key, shiftKey, controlKey, altKey, metaKey, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
      write.free();
    }
  }
  static doNavigateCommand(command) {
    let functionCleanupArena = new CleanupArena();
    const commandSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, command)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const write = new DiplomatWriteBuf(wasm);
    const result = wasm.MathCat_do_navigate_command(diplomatReceive.buffer, commandSlice.ptr, write.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return write.readString8();
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
      write.free();
    }
  }
  static setNavigationNode(id, offset) {
    let functionCleanupArena = new CleanupArena();
    const idSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, id)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_set_navigation_node(diplomatReceive.buffer, idSlice.ptr, offset);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
    }
  }
  static getNavigationMathml() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_navigation_mathml(diplomatReceive.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new Uint32Array(wasm.memory.buffer, diplomatReceive.buffer, 1)[0];
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  static getNavigationMathmlId() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_navigation_mathml_id(diplomatReceive.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new Uint32Array(wasm.memory.buffer, diplomatReceive.buffer, 1)[0];
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  /**
   * The ids of the MathML elements to highlight for the current navigation node, and the character to highlight.
   * A node that intent made (e.g., `v₀` in `v₀²`) is not displayed: the MathML elements in it are returned
   * (`v` and `0`), in document order. If there are none (e.g., a literal in an intent), the id of the element it
   * came from is returned. Unless intent made the navigation node, this is the same as `get_navigation_mathml_id`
   * with the id in a list.
   */
  static getNavigationHighlightIds() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_navigation_highlight_ids(diplomatReceive.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new MathCatNavigationHighlight(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  static getBraillePosition() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 9, 4, true);
    const result = wasm.MathCat_get_braille_position(diplomatReceive.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return BraillePosition._fromFFI(internalConstructor, diplomatReceive.buffer);
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  static getNavigationNodeFromBraillePosition(position) {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_navigation_node_from_braille_position(diplomatReceive.buffer, position);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new Uint32Array(wasm.memory.buffer, diplomatReceive.buffer, 1)[0];
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  static getSupportedBrailleCodes() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_supported_braille_codes(diplomatReceive.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new MathCatStringList(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  static getSupportedLanguages() {
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_supported_languages(diplomatReceive.buffer);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new MathCatStringList(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      diplomatReceive.free();
    }
  }
  static getSupportedSpeechStyles(lang) {
    let functionCleanupArena = new CleanupArena();
    const langSlice = functionCleanupArena.alloc(DiplomatBuf.sliceWrapper(wasm, DiplomatBuf.str8(wasm, lang)));
    const diplomatReceive = new DiplomatReceiveBuf(wasm, 5, 4, true);
    const result = wasm.MathCat_get_supported_speech_styles(diplomatReceive.buffer, langSlice.ptr);
    try {
      if (!diplomatReceive.resultFlag) {
        const cause = new MathCatError(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
        throw new globalThis.Error("MathCatError: " + cause.toString(), { cause });
      }
      return new MathCatStringList(internalConstructor, ptrRead(wasm, diplomatReceive.buffer), []);
    } finally {
      FUNCTION_PARAM_ALLOC.clean();
      functionCleanupArena.free();
      diplomatReceive.free();
    }
  }
  constructor(symbol, ptr, selfEdge) {
    return this.#internalConstructor(...arguments);
  }
};

// ../../../../tmp/webbook-mathcat-ujKPdB/MathCATForJS/entry.mjs
var wasmSHA256 = "0be0d199c29371011cf12c9db0054a61f5d51b63a2bd889a28d2e3a09ecdcacf";
export {
  MathCat,
  init,
  wasmSHA256
};
