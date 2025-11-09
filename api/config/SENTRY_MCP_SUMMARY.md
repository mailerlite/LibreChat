# Sentry MCP Error Tracking - Implementation Summary

## The Problem
MCP errors were being logged by Winston but not captured by Sentry, while LiteLLM HTTP performance events were working fine.

## Root Cause
The `winston-transport-sentry-node` package wasn't properly handling the MCP error logging pattern where an Error object is passed as the second parameter:
```javascript
logger.error('[MCP][User: 123][server][tool] Tool call failed', errorObject);
```

## The Solution

### 1. Created Custom Sentry Transport (`api/config/sentryTransport.js`)
A custom Winston transport that:
- Properly extracts the `[MCP]` prefix from log messages
- Handles Error objects passed as metadata
- Auto-tags MCP errors with:
  - `mcp.error: true`
  - `mcp.server: <server-name>`
  - `mcp.tool: <tool-name>`
  - `user.id: <user-id>`

### 2. Updated Winston Configuration (`api/config/winston.js`)
- Replaced `winston-transport-sentry-node` with our custom transport
- Now properly captures all MCP error patterns

### 3. Enhanced Sentry Configuration (`api/config/sentry.js`)
- Added debug logging for development
- Enhanced message detection to check multiple locations
- Added breadcrumb hook for better debugging

### 4. Updated Test Script (`api/config/test-sentry.js`)
- Added test case (4.5) that mimics production MCP error logging
- Now tests the exact pattern: `logger.error('[MCP]...', errorObject)`

## Files Changed
1. ✅ `api/config/sentryTransport.js` (new file)
2. ✅ `api/config/winston.js` (updated to use custom transport)
3. ✅ `api/config/sentry.js` (enhanced detection and debugging)
4. ✅ `api/config/test-sentry.js` (added MCP error pattern test)
5. ✅ `api/config/SENTRY_MCP_FIX.md` (comprehensive documentation)
6. ✅ `api/config/SENTRY_MCP_SUMMARY.md` (this file)

## Testing
Run the test script:
```bash
node api/config/test-sentry.js
```

Expected: 8 events in Sentry, including all MCP errors properly tagged.

## Verification
After deployment, check your Sentry dashboard for:
- Events tagged with `mcp.error:true`
- Filter by `mcp.server:<name>` or `mcp.tool:<name>`
- MCP errors should now appear with full context

## Benefits
✅ All MCP errors now captured in Sentry
✅ Tagged for easy filtering and analysis
✅ User tracking enabled for MCP errors
✅ Better debugging with proper context
✅ Future-proof for new MCP error patterns

## Next Steps
1. Deploy the changes
2. Monitor Sentry dashboard for MCP errors
3. Verify tags are working correctly
4. Adjust filters if needed

## Debugging in Development
Set `NODE_ENV=development` to see:
- Sentry beforeSend event structure
- MCP-related breadcrumbs
- Winston transport initialization

## Sentry Dashboard Queries
```
# All MCP errors
mcp.error:true

# By server
mcp.server:intercom

# By tool
mcp.tool:search_conversations

# Combined
mcp.error:true AND mcp.server:github
```

