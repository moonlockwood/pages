"""Finite checks for 'What makes four objects?'   Python 3.10+  /  no packages.

Run: python verify_relations.py
Add --full to enumerate all binary linear codes of lengths 1 through 6
and the complete local GL(2,2)^6 orbits of the two six-site tensors.
Outputs JSON on stdout. No files, network access or random inputs.

Coordinate 1 is the leftmost printed bit, stored as the low bit.
A code is a set of integer words. A tensor over F2 is a bit set with
one bit at each word. All ranks and all tests here are exact.
"""
from argparse import ArgumentParser
from collections import Counter
from functools import lru_cache
from itertools import combinations, permutations
from json import dumps
from math import factorial


def check(ok, context):
    if not ok:
        raise AssertionError(context)


def word(x, n=6):
    return format(x, f'0{n}b')[::-1]


def label(mask, n=6):
    return ''.join(str(i+1) for i in range(n) if mask >> i & 1)


def span(vectors):
    result = {0}
    for x in vectors:
        result |= {y ^ x for y in result}
    return frozenset(result)


def pivot_basis(vectors):
    pivots = {}
    for x in vectors:
        while x:
            i = x.bit_length()
            if i not in pivots:
                pivots[i] = x
                break
            x ^= pivots[i]
    return pivots


@lru_cache(None)
def product_vectors(k):
    # At each site the three nonzero vectors are (1,0), (0,1), (1,1).
    if not k:
        return (1,)
    return tuple(x * y for x in product_vectors(k-1)
                 for y in (1, 1 << (1 << (k-1)), 1 + (1 << (1 << (k-1)))))


@lru_cache(None)
def pack_table(n, s):
    ids = [i for i in range(n) if s >> i & 1]
    return tuple(sum(((x >> i) & 1) << j for j, i in enumerate(ids)) for x in range(1 << n))


@lru_cache(None)
def range_stats(k, columns):
    # Directly enumerate every decomposable nonzero binary vector.
    cols = pivot_basis(columns)
    products = []
    for v in product_vectors(k):
        r = v
        while r and r.bit_length() in cols:
            r ^= cols[r.bit_length()]
        if not r:
            products.append(v)
    return (len(cols), len(products), len(pivot_basis(products)))


def stats(c, n, s):
    # Split index set into S (row bits) and its complement (columns).
    pack = pack_table(n, s)
    cols = {}
    for x in c:
        j = x & ~s
        cols[j] = cols.get(j, 0) ^ (1 << pack[x])
    return range_stats(s.bit_count(), tuple(sorted(set(cols.values()))))


def recover(c, n):
    # Only the product-span criterion sees the tensor. Inclusion-minimal
    # failing subsets are added as generators, ordered by cardinality.
    failing = []
    for s in sorted(range(1, 1 << n), key=int.bit_count):
        dim, _, pdim = stats(c, n, s)
        if dim != pdim and not any(t & s == t for t in failing):
            failing.append(s)
    return span(failing)


def codes(n):
    # Generate each subspace once by adjoining a new highest pivot bit.
    if not n:
        yield frozenset({0})
        return
    bit = 1 << (n-1)
    for c in codes(n-1):
        yield c
        unseen = set(range(bit))
        while unseen:
            y = min(unseen)
            coset = {x ^ y for x in c}
            unseen -= coset
            yield c | frozenset(bit | x for x in coset)


def exhaustive():
    out = {}
    for n in range(1, 7):
        tested = nonfree = 0
        for c in codes(n):
            free = sum(1 << i for i in range(n) if (1 << i) in c)
            core = frozenset(x for x in c if not (x & free))
            check(recover(c, n) == core, (n, c, 'recover'))
            tested += 1
            nonfree += int(not free)
            for s in range(1, 1 << n):
                dim, _, pdim = stats(c, n, s)
                contains = any(x and not (x & ~s) for x in core)
                check((dim != pdim) == contains, (c, s, dim, pdim))
        check(tested == [1, 2, 5, 16, 67, 374, 2825][n], 'subspace count')
        out[n] = {'tested': tested, 'without_free_bit': nonfree}
    return out


def orbit(c):
    # Elementary row additions in both directions generate GL(2,F2).
    start = sum(1 << x for x in c)
    seen, pending = {start}, [start]
    masks = [(1 << i, sum(1 << x for x in range(64) if x >> i & 1)) for i in range(6)]
    while pending:
        t = pending.pop()
        for h, m in masks:
            for u in (t ^ ((t & m) >> h), t ^ ((t & ~m) << h)):
                if u not in seen:
                    seen.add(u)
                    pending.append(u)
    return seen


def move_audit():
    # Rows are left states and columns are right states of K4,4.
    # One letter must occupy a perfect matching. Sort letters by row 0.
    matchings = list(permutations(range(4)))
    total, viable = 0, []
    for ms in combinations(matchings, 4):
        if any(len({m[j] for m in ms}) < 4 for j in range(4)):
            continue
        total += 1
        moves = [tuple(4 + v for v in m) + tuple(m.index(v) for v in range(4)) for m in ms]
        if not all(a[b[x]] == b[a[x]] for a,b in combinations(moves,2) for x in range(8)):
            continue
        check(all(a[b[c[d[x]]]] == x for a,b,c,d in [moves] for x in range(8)), 'all moves')
        viable.append([''.join('ABCD'[next(j for j,m in enumerate(ms) if m[r]==k)]
                               for k in range(4)) for r in range(4)])
    check((total, len(viable)) == (24, 6), 'colourings')
    return {'partitions':total, 'commuting':viable}


def recover_moves(n):
    # Index antipodal pairs by the representative whose highest bit is 0.
    # After graph construction the recovery step uses only adjacency.
    v = 1 << (n-1)
    steps = [1 << i for i in range(n-1)] + [v-1]
    adj = [{x ^ s for s in steps} for x in range(v)]
    def edge(a,b):
        return min(a,b),max(a,b)
    links = {edge(i,j):set() for i in range(v) for j in adj[i]}
    for a,b in links:
        for c in adj[b]-{a}:
            for d in (adj[a] & adj[c])-{b}:
                links[a,b].add(edge(c,d))
    seen, groups = set(), []
    for e in links:
        if e in seen:
            continue
        group, stack = {e}, [e]
        while stack:
            nxt = links[stack.pop()] - group
            group.update(nxt)
            stack.extend(nxt)
        groups.append(group)
        seen.update(group)
    if n>=5:
        check(len(groups)==n and all(len({a^b for a,b in g})==1 for g in groups),'directions')
        for g,h in combinations(groups,2):
            channel, stack = {0:0}, [0]
            while stack:
                a = stack.pop()
                for b in adj[a]:
                    k = edge(a,b)
                    val = channel[a] ^ int(k in g or k in h)
                    if b not in channel:
                        stack.append(b)
                        channel[b] = val
                    check(channel[b] == val, 'path independence')
            check(len(channel) == v, 'channel coverage')
    else:
        check(len(groups)==1,'folded four-cube ambiguity')
    return {'states':v, 'edges':len(links), 'opposite_edge_classes':len(groups)}


def main(full):
    edges = list(combinations(range(4), 2))
    c = frozenset(sum((((x >> i) ^ (x >> j)) & 1) << e
                      for e, (i, j) in enumerate(edges)) for x in range(16))
    dual = frozenset(y for y in range(64) if all((x & y).bit_count() % 2 == 0 for x in c))
    check(len(c) == len(dual) == 8 and c != dual, 'distinct codes')
    for source, target in ((c, dual), (dual, c)):
        for y in range(64):
            coeff = sum((-1)**((x & y).bit_count()) for x in source)
            check(coeff == 8 * int(y in target), 'Hadamard')
        check(recover(source, 6) == source, 'reconstruction')
    profile = [stats(c, 6, s)[0] for s in range(64)]
    check(profile == [stats(dual, 6, s)[0] for s in range(64)], 'rank profiles')
    # Search all candidate 3-dimensional binary codes, then all site permutations.
    matches = [d for d in codes(6) if len(d) == 8 and
               all(stats(d, 6, s)[0] == profile[s] for s in range(1, 63))]
    check(set(matches) == {c, dual}, 'codes with identical ranks')
    sym = Counter()
    for p in permutations(range(6)):
        image = [sum(((x >> i) & 1) << p[i] for i in range(6)) for x in range(64)]
        inv = all(profile[s] == profile[image[s]] for s in range(64))
        d = frozenset(image[x] for x in c)
        sym['rank_profile'] += inv
        sym['same_code'] += d == c
        sym['dual_code'] += d == dual
    check(tuple(sym[k] for k in ('rank_profile','same_code','dual_code')) == (48,24,24), sym)
    triples = {label(s): stats(c, 6, s) for s in range(64) if s.bit_count() == 3}
    check(Counter(triples.values()) == {(4, 1, 1):4, (4, 4, 4):4, (8, 27, 8):12}, triples)
    data = {'cut_code': sorted(map(word, c)), 'cycle_code': sorted(map(word, dual)),
            'site_permutations':factorial(6), 'symmetries':dict(sym),
            'code_candidates_dimension_3':sum(1 for d in codes(6) if len(d)==8),
            'matching_rank_profiles':len(matches), 'hadamard_both_directions':True,
            'triples_format':['rank','nonzero_product_vectors','rank_of_product_span'],
            'triples_in_cut_code':dict(sorted(triples.items()))}
    if full:
        data['all_subspaces'] = exhaustive()
        data['unlabelled_moves_n4'] = move_audit()
        data['square_recovery'] = {n:recover_moves(n) for n in range(4,10)}
        a, b = orbit(c), orbit(dual)
        check(a.isdisjoint(b), 'disjoint orbits')
        data['GL2_F2_six_sites'] = {'group_size':6**6, 'orbit_sizes':[len(a),len(b)],
                                    'overlap':len(a & b)}
    print(dumps(data, indent=2))


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--full', action='store_true')
    main(parser.parse_args().full)
