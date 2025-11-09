# Enhanced MCP and Tool Error Logging with Sentry Integration

## Overview

This PR adds comprehensive error logging to Sentry for MCP (Model Context Protocol) tools, agent tools, and model output errors. It provides rich contextual information for debugging production issues while maintaining dual logging to both Winston (file-based) and Sentry (monitoring/alerting).

## 🎯 What We're Logging to Sentry

### 1. MCP Tool Call Errors

**Where:** `api/server/services/MCP.js` (line 392-420)

**When Triggered:**
- MCP server connection failures
- Tool execution errors
- OAuth authentication errors
- Network timeouts
- Server-side validation errors

**Context Captured:**
```javascript
{
  error: {
    message: string,           // Error message
    name: string,              // Error name/type
    type: string,              // Constructor name
    code: string,              // Error code (e.g., ECONNREFUSED)
    status: number,            // HTTP status code if applicable
    stack: string              // Full stack trace
  },
  tool: {
    name: string,              // Tool name
    serverName: string,        // MCP server name
    arguments: object          // Tool input parameters (the arguments passed to the tool)
  },
  user: {
    id: string                 // User ID who triggered the error
  },
  request: {
    provider: string,          // AI provider (e.g., "openai", "anthropic")
    model: string              // Model name (e.g., "gpt-4", "claude-3")
  }
}
```

**Sentry Tags:**
- `mcp.error: true`
- `mcp.server: <server-name>`
- `mcp.tool: <tool-name>`
- `user.id: <user-id>`

**Example Log Message:**
```
[MCP][shopify-dev-mcp][search_docs_chunks][User: 690f63ecf2de2608796379a4] Error calling MCP tool:
```

---

### 2. MCP Schema Validation Errors (Assistants API Flow)

**Where:** `api/server/services/ToolService.js` (line 320-419)

**When Triggered:**
- Tool input doesn't match expected schema
- Missing required parameters
- Type mismatches in tool arguments
- Zod validation errors

**Context Captured:**
```javascript
{
  error: {
    message: string,
    name: string,
    type: string,
    code: string,
    status: number,
    stack: string
  },
  tool: {
    callId: string,            // Tool call ID
    name: string,              // Tool name
    isMCP: boolean,            // Whether it's an MCP tool
    mcpServer: string,         // MCP server name (if MCP tool)
    input: object,             // The actual tool input that failed validation
    inputType: string,         // Type of input (e.g., "object", "string")
    inputRaw: string           // JSON stringified input for inspection
  },
  user: {
    id: string,
    email: string,             // User email (if available)
    username: string           // Username (if available)
  },
  request: {
    endpoint: string,          // API endpoint
    model: string,             // Model being used
    conversationId: string,    // Conversation ID
    messageId: string,         // Message ID
    parentMessageId: string    // Parent message ID
  },
  schema: {
    expectedParameters: string,   // What parameters were expected
    receivedInput: object,        // What was actually received
    missingRequired: string       // Which required params are missing
  },
  metadata: {
    timestamp: string,
    isSchemaValidationError: boolean,
    errorSource: string,
    actionIndex: number,          // Which action in the batch failed
    totalActions: number          // Total actions being processed
  }
}
```

**Sentry Tags:**
- `mcp.error: true` (for MCP tools)
- `mcp.server: <server-name>` (for MCP tools)
- `mcp.tool: <tool-name>` (for MCP tools)
- `tool.validation_error: true` (for non-MCP tools)
- `tool.name: <tool-name>` (for non-MCP tools)
- `user.id: <user-id>`

**Example Log Messages:**
```
[MCP][shopify-dev-mcp][validate_graphql_codeblocks][User: 690f63ecf2de2608796379a4] Schema validation error - Tool input did not match expected schema

[Tool Schema Validation][web_search][User: 690f63ecf2de2608796379a4] Tool input did not match expected schema
```

---

### 3. MCP Schema Validation Errors (Agents Flow)

**Where:** `api/server/controllers/agents/client.js` (line 92-216)

**When Triggered:**
- Same as ToolService, but for the Agents API flow
- Tool call errors in LangGraph-based agent execution

**Context Captured:**
```javascript
{
  error: {
    message: string,
    name: string,
    type: string,
    code: string,
    status: number,
    stack: string
  },
  tool: {
    id: string,                // Tool ID
    name: string,              // Tool name
    isMCP: boolean,
    mcpServer: string,
    callId: string,            // Current tool call ID
    arguments: object,         // Tool arguments from the call
    argumentsRaw: string       // JSON stringified arguments
  },
  user: {
    id: string,
    email: string,
    username: string
  },
  request: {
    threadId: string,          // LangGraph thread ID
    runId: string,             // LangGraph run ID
    conversationId: string,
    model: string,
    provider: string
  },
  graph: {
    messageCount: number,         // Total messages in graph state
    lastMessageType: string,      // Type of last message
    lastMessageContent: string,   // Content of last message (truncated)
    toolCallsCount: number,       // Number of tool calls in last message
    currentToolCallIndex: number, // Index of current failing tool call
    stateSnapshot: string         // Graph state snapshot (truncated to 1000 chars)
  },
  schema: {
    expectedParameters: string,
    receivedArguments: object,
    missingRequired: string
  },
  metadata: {
    timestamp: string,
    isSchemaValidationError: boolean,
    errorSource: string
  }
}
```

**Sentry Tags:** Same as ToolService

**Example Log Messages:** Same as ToolService

---

### 4. Agent Execution Errors

**Where:** `api/server/controllers/agents/client.js` (line 1255-1263)

**When Triggered:**
- Graph recursion limit reached
- Unhandled errors in agent execution
- Agent crashes or unexpected failures

**Context Captured:**
```javascript
{
  error: {
    message: string,
    name: string,
    type: string,
    code: string,
    stack: string
  },
  agent: {
    name: string,              // Agent name
    isRecursionError: boolean  // Whether it's a recursion limit error
  },
  user: {
    id: string
  },
  request: {
    conversationId: string,
    messageId: string,
    model: string,
    provider: string
  },
  metadata: {
    timestamp: string,
    errorSource: string
  }
}
```

**Sentry Tags:**
- `agent.error: true`
- `agent.name: <agent-name>`
- `agent.recursion_limit: true` (if recursion error)
- `user.id: <user-id>`

**Example Log Messages:**
```
[Agent Error][my-agent][User: 690f63ecf2de2608796379a4] Graph recursion limit reached

[Agent Error][my-agent][User: 690f63ecf2de2608796379a4] Unhandled error type
```

---

### 5. Malformed Tool Call Output (Model Output Errors)

**Where:** `api/server/controllers/agents/callbacks.js` (line 26-97)

**When Triggered:**
- Model generates tool calls as plain text instead of structured format
- Detected patterns: `<|python_tag|>`, `<|tool_call|>`, JSON in text
- Model outputs tool call JSON but doesn't properly invoke the function
- Happens with some local models (Ollama, etc.) that don't properly format tool calls

**Context Captured:**
```javascript
{
  error: {
    type: 'MalformedToolCallOutput',
    message: string
  },
  model: {
    provider: string,          // Model provider
    name: string               // Model name
  },
  content: {
    sample: string,            // First 500 chars of malformed output
    length: number,            // Total content length
    containsPatterns: array    // Which patterns were detected (e.g., ["<|python_tag|>"])
  },
  toolCalls: {
    detected: number,          // Number of tool calls detected in text
    samples: array             // Sample tool calls extracted (first 3)
  },
  user: {
    id: string
  },
  request: {
    conversationId: string,
    messageId: string,
    provider: string,
    model: string
  },
  metadata: {
    timestamp: string,
    errorSource: string
  }
}
```

**Sentry Tags:**
- *(No specific tags, but searchable by message pattern)*

**Logged as:** `warning` level (not an error, but indicates model misconfiguration)

**Example Log Message:**
```
[Model Output Error][ollama][llama3.1][User: 690f63ecf2de2608796379a4] Malformed tool call output - Model generated tool calls in text instead of structured format
```

**Detection in Both Flows:**
- Non-streaming: Detected in `ModelEndHandler.handle()` (line 143-153)
- Streaming: Detected in `ON_MESSAGE_DELTA` handler (line 298-310)

---

## ❌ What We're NOT Logging to Sentry

### 1. User-Initiated Cancellations
- **Not logged:** When users click "Cancel" or "Stop generating" in the UI
- **Reason:** These are intentional user actions, not errors
- **Where filtered:** Errors with `AbortController` signals are not sent to Sentry

### 2. Rate Limiting / Quota Errors
- **Not logged:** OpenAI/Anthropic rate limit errors (429 status codes)
- **Reason:** Expected behavior, should be handled at application level
- **Note:** Currently logged to Winston only

### 3. Invalid API Keys
- **Not logged:** Authentication errors from AI providers
- **Reason:** Configuration issue, not a runtime bug
- **Note:** Currently logged to Winston only

### 4. Regular Tool Execution Errors (Non-MCP)
- **Not logged:** Errors from built-in tools (web search, image generation, etc.)
- **Reason:** Only MCP and schema validation errors are prioritized
- **Exception:** Schema validation errors for ANY tool are logged

### 5. Info/Debug Level Logs
- **Not logged:** `logger.info()`, `logger.debug()`, `logger.verbose()`
- **Reason:** Sentry is for errors/warnings only
- **Note:** These go to Winston file logs only

### 6. Successful Operations
- **Not logged:** Successful tool calls, successful agent runs
- **Reason:** No need to track success in error monitoring
- **Note:** Success metrics should use separate analytics

---

## 🏗️ Architecture

### Dual Logging Approach

All errors are logged to **BOTH** Winston (file-based) and Sentry (monitoring):

```javascript
// Pattern used throughout the codebase
logger.error(message, errorContext);        // Winston (local files)
sentryLogger.error(message, errorContext);  // Sentry (remote monitoring)
```

**Why Dual Logging?**
1. **Winston:** Historical logs, debugging on server, log rotation
2. **Sentry:** Real-time alerts, error aggregation, user tracking, performance monitoring

### sentryLogger Module

**File:** `api/utils/sentryLogger.js`

**Purpose:** 
- Direct integration with Sentry SDK
- Bypasses Winston transport issues
- Automatic tag and user extraction from message format
- Full control over what gets sent to Sentry

**API:**
```javascript
const sentryLogger = require('~/utils/sentryLogger');

// Error level (sends to Sentry)
sentryLogger.error(message, errorOrMetadata);

// Warning level (sends to Sentry)
sentryLogger.warn(message, metadata);

// Info/Debug (does NOT send to Sentry, passes through to Winston)
sentryLogger.info(message, metadata);
sentryLogger.debug(message, metadata);
```

**Tag Extraction:**
- Automatically extracts tags from message format: `[MCP][server][tool][User: id]`
- Supports: MCP errors, Tool validation, Agent errors
- Tags are searchable/filterable in Sentry dashboard

### Winston Configuration

**File:** `api/config/winston.js`

**Changes:**
- Added `extractMCPTags()` format function
- Extracts tags from log messages for Winston transport
- No longer uses Winston Sentry transport (removed for reliability)
- Tags are preserved in Winston logs for consistency

---

## 📊 Sentry Dashboard Usage

### Searching for Errors

**Find all MCP errors:**
```
mcp.error:true
```

**Find errors from specific MCP server:**
```
mcp.server:shopify-dev-mcp
```

**Find schema validation errors:**
```
tool.validation_error:true
```

**Find errors for specific user:**
```
user.id:690f63ecf2de2608796379a4
```

**Find malformed tool call outputs:**
```
message:"Malformed tool call output"
```

**Find agent recursion errors:**
```
agent.recursion_limit:true
```

### Issue Grouping

Sentry automatically groups similar errors by:
- Error message pattern
- Stack trace similarity
- MCP server + tool combination
- User (for user-specific issues)

### Context Inspection

For each error in Sentry, you can inspect:
- **Extra Context:** Full `errorContext` object with all details
- **User:** User ID, email, username (if available)
- **Tags:** MCP server, tool name, validation error flags
- **Breadcrumbs:** Event history leading up to the error
- **Stack Trace:** Full error stack with source maps

---

## 🔧 Configuration

### Required Environment Variables

```env
SENTRY_ENABLED=true
SENTRY_DSN=https://your-key@your-org.ingest.sentry.io/your-project-id
SENTRY_ENVIRONMENT=production  # or "development", "staging"
```

### Optional Environment Variables

```env
SENTRY_TRACES_SAMPLE_RATE=0.0     # Disable performance tracing (only errors)
SENTRY_DEBUG=false                # Enable for Sentry SDK debugging
```

---

## 📁 Files Changed

### Core Implementation
- ✅ `api/utils/sentryLogger.js` (new) - Direct Sentry integration wrapper
- ✅ `api/config/sentry.js` (modified) - Sentry SDK initialization
- ✅ `api/config/winston.js` (modified) - Added `extractMCPTags` function

### MCP Error Logging
- ✅ `api/server/services/MCP.js` (modified) - MCP tool call error logging
- ✅ `api/server/services/ToolService.js` (modified) - Schema validation error logging (Assistants API)
- ✅ `api/server/controllers/agents/client.js` (modified) - Schema validation error logging (Agents API) + Agent execution errors
- ✅ `api/server/controllers/agents/callbacks.js` (modified) - Malformed tool call detection

### Dependencies
- ✅ `package.json` - Added `@sentry/node: ^8.55.0`
- ✅ `package-lock.json` - Lockfile updated

---

## 🧪 Testing

### Manual Testing Steps

1. **Test MCP Connection Error:**
   ```
   # Stop MCP server, then trigger a tool call
   # Expected: Error logged to Sentry with mcp.error tag
   ```

2. **Test Schema Validation Error:**
   ```
   # Prompt that causes invalid tool parameters:
   "Use the Shopify MCP tool with invalid parameters: price='free', inventory=-5"
   # Expected: Schema validation error logged with full context
   ```

3. **Test Malformed Tool Call:**
   ```
   # Use Ollama model with tools enabled
   # Look for <|python_tag|> or similar patterns in output
   # Expected: Warning logged to Sentry
   ```

4. **Test Agent Recursion:**
   ```
   # Create agent with circular logic causing recursion
   # Expected: Agent recursion error logged
   ```

### Verifying in Sentry

1. Go to Sentry dashboard
2. Navigate to Issues
3. Filter by tags: `mcp.error:true`
4. Verify error context is complete
5. Check that user information is attached
6. Verify tags are present and correct

---

## 🔒 Privacy & Security

### Redaction
- Error messages are redacted by Winston's `redactFormat()`
- Sensitive data (API keys, tokens) are automatically removed
- User passwords never logged

### User Information
- Only user ID, email, username logged (no passwords)
- PII can be scrubbed in Sentry settings if needed
- Configure data scrubbing in Sentry project settings

### Tool Arguments
- Tool input parameters ARE logged (needed for debugging)
- Review tool inputs to ensure no sensitive data passed
- Consider additional redaction for specific tools if needed

---

## 📈 Benefits

1. **Real-time Error Monitoring:** Get alerted immediately when MCP errors occur
2. **Rich Context:** Full request/response context for debugging production issues
3. **User-Specific Tracking:** Track errors by user to identify user-specific issues
4. **Trend Analysis:** Identify patterns in MCP failures (which servers/tools fail most)
5. **Performance Insights:** Understand which tools are causing the most errors
6. **Schema Validation Debugging:** See exactly what parameters were sent vs expected
7. **Model Quality Monitoring:** Track malformed outputs to identify problematic models

---

## 🚀 Future Enhancements

### Potential Additions (Not Implemented)
- [ ] Track MCP tool execution time (performance monitoring)
- [ ] Log successful tool calls at info level (analytics)
- [ ] Add Sentry breadcrumbs for tool call chain
- [ ] Custom Sentry dashboard for MCP health
- [ ] Alert rules for high error rates per server
- [ ] Integration with AI provider status pages
- [ ] Automatic issue assignment based on MCP server
- [ ] Track model-specific error rates for tool calling

---

## 📝 Notes

- Winston logging continues to work as before (backward compatible)
- Sentry integration is optional (disabled if `SENTRY_ENABLED=false`)
- No breaking changes to existing error handling
- All changes are additive (logging only, no business logic changes)
- Compatible with both Assistants API and Agents API flows

---

## 🤝 Contributing

When adding new error logging:

1. Use `sentryLogger.error()` for errors that need monitoring
2. Include structured `errorContext` object
3. Follow message format: `[Category][Details][User: id] Description`
4. Add relevant tags for filtering
5. Test in Sentry dashboard to verify context

**Message Format Guidelines:**
```javascript
// MCP errors
`[MCP][${serverName}][${toolName}][User: ${userId}] Description`

// Tool validation
`[Tool Schema Validation][${toolName}][User: ${userId}] Description`

// Agent errors
`[Agent Error][${agentName}][User: ${userId}] Description`

// Model output errors
`[Model Output Error][${provider}][${model}][User: ${userId}] Description`
```

This format enables automatic tag extraction by `sentryLogger`.

