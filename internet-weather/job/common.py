"""The statistics every source of the job shares. The polite request, time and files are
the shared fetcher's (jobs/fetcher.py)."""

import statistics


def median_and_spread(values):
    """The median, and the spread as 1.4826 times the median absolute deviation
    (comparable to a standard deviation, untroubled by one wild value).
    Spread is None with fewer than two values; both are None with none."""
    values = [v for v in values if v is not None]
    if not values:
        return None, None
    middle = statistics.median(values)
    if len(values) < 2:
        return middle, None
    return middle, 1.4826 * statistics.median(abs(v - middle) for v in values)
