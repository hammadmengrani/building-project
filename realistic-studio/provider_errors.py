"""Safe provider diagnostics: only documented quota headers, never response secrets."""
import math
import re


def _duration_seconds(value):
    text=str(value or '').strip()
    if not text:
        return None
    try:
        number=float(text)
        return number if math.isfinite(number) and number>=0 else None
    except ValueError:
        pass
    matches=list(re.finditer(r'(\d+(?:\.\d+)?)(ms|s|m|h)',text))
    if not matches or ''.join(m.group(0) for m in matches)!=re.sub(r'\s+','',text):
        return None
    scale={'ms':0.001,'s':1,'m':60,'h':3600}
    total=sum(float(m.group(1))*scale[m.group(2)] for m in matches)
    return total if math.isfinite(total) else None


def rate_limit_wait_seconds(exc, max_wait=45):
    headers=getattr(getattr(exc,'response',None),'headers',{}) or {}
    delays=[]
    retry_after=_duration_seconds(headers.get('retry-after'))
    if retry_after is not None:
        delays.append(retry_after)
    for remaining,reset in [
        ('x-ratelimit-remaining-tokens','x-ratelimit-reset-tokens'),
        ('x-ratelimit-remaining-requests','x-ratelimit-reset-requests')]:
        if str(headers.get(remaining,'')).strip() not in ('0',''):
            continue
        seconds=_duration_seconds(headers.get(reset))
        if seconds is not None and seconds<=max_wait:
            delays.append(seconds)
    tokens_reset=_duration_seconds(headers.get('x-ratelimit-reset-tokens'))
    if tokens_reset is not None:
        if tokens_reset>max_wait:
            return None
        delays.append(tokens_reset)
    if not delays:
        return None
    delay=max(delays)
    if delay>max_wait:
        return None
    return min(max_wait, delay+0.5)


def rate_limit_message(exc, retried=False):
    headers=getattr(getattr(exc,'response',None),'headers',{}) or {}
    parts=['Groq quota/rate limit reached. ' + (
        'One automatic retry was attempted after waiting, but the limit was still active. No further retry was sent.'
        if retried else 'No automatic retry was sent.'),]
    wait=headers.get('retry-after')
    try:
        seconds=float(wait)
        if math.isfinite(seconds) and 0<=seconds<=604800:
            parts.append(f'Groq says wait at least {math.ceil(seconds)} seconds before retrying.')
    except (ValueError,TypeError):
        pass
    for remaining,reset,label in [
        ('x-ratelimit-remaining-requests','x-ratelimit-reset-requests','daily requests'),
        ('x-ratelimit-remaining-tokens','x-ratelimit-reset-tokens','minute tokens')]:
        value=str(headers.get(remaining,''))
        duration=str(headers.get(reset,''))
        if re.fullmatch(r'\d{1,12}',value):
            detail=f'Remaining {label}: {value}'
            if duration and re.fullmatch(r'[0-9hms.µ ]{1,60}',duration):
                detail+=f'; reset in {duration}'
            parts.append(detail+'.')
    if len(parts)==1:
        parts.append('Exact reset time was not provided here. Check your Groq Console Limits page. Local project builds and examples still work without Groq.')
    return ' '.join(parts)
