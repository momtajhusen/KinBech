import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, CalendarDays, ChevronDown, Filter, Image as ImageIcon, Search, Store, Tag, Trash2, X } from 'lucide-react';
import api from '../services/api';
import ViewToggle, { useViewMode } from '../components/ViewToggle';
import InfiniteLoader from '../components/InfiniteLoader';
import useInfiniteList from '../utils/useInfiniteList';
import useDebounce from '../utils/useDebounce';
import { useTheme } from '../context/ThemeContext';
import { mediaUrl } from '../../config';
import RecordModal from '../components/RecordModal';
import PromptModal from '../components/PromptModal';
import { toast } from '../components/Feedback';
import { LISTING_REJECT_REASONS, heldReason } from '../utils/moderationReasons';

const isVideoUrl = (url) => /\.(mp4|mov|m4v|webm|3gp)(\?|$)/i.test(String(url || '')) || String(url || '').includes('/video');

const Listings = () => {
  const { colors } = useTheme();
  const [params] = useSearchParams();
  const queryQ = params.get('q') || '';
  const [searchTerm, setSearchTerm] = useState(queryQ);
  const [selected, setSelected] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [filter, setFilter] = useState('all');
  const [view, setView] = useViewMode('listings', 'card');
  const [playingVideoId, setPlayingVideoId] = useState(null);
  const debouncedSearch = useDebounce(searchTerm);
  
  const limit = 20;

  const getStatusBadge = (status) => {
    switch (status) {
      case 'active':
        return <span className="status-badge active">Active</span>;
      case 'reported':
        return <span className="status-badge reported">Reported</span>;
      case 'pending':
        return <span className="status-badge pending">Pending Review</span>;
      case 'sold':
        return <span className="status-badge sold">Sold</span>;
      case 'removed':
        return <span className="status-badge rejected">Removed</span>;
      default:
        return <span className="status-badge">{status}</span>;
    }
  };

  const fetchPage = useCallback(async (page) => {
    const response = await api.get('/listings/admin/all', {
      params: {
        status: filter,
        q: debouncedSearch,
        page,
        limit
      }
    });
    
    const { listings: data, total: totalCount, totalPages: pages } = response.data;
    
    const listingsData = data.map(listing => ({
      id: listing.id || listing._id,
      title: listing.title,
      postDate: listing.createdAt,
      seller: { 
        name: listing.seller?.name || 'Unknown', 
        type: listing.sellerType 
      },
      shop: listing.shopId ? { name: listing.shopId.name || listing.shopId } : null,
      category: listing.category,
      price: listing.price,
      photos: Array.isArray(listing.photos) ? listing.photos : [],
      location: listing.location || '',
      status: listing.status,
      reportsCount: listing.reportsCount || 0,
      moderationReason: listing.moderationReason || '',
      matchedKeywords: listing.matchedKeywords || [],
    }));
    
    return { items: listingsData, total: totalCount || 0, totalPages: pages || 1 };
  }, [filter, debouncedSearch, limit]);

  const {
    items: listings, total, loading, loadingMore, hasMore, loadMore, reload: fetchListings,
  } = useInfiniteList(fetchPage);

  useEffect(() => {
    setSearchTerm(queryQ);
  }, [queryQ]);

  const filterOptions = [
    { value: 'all', label: 'All Listings' },
    { value: 'reported', label: 'Reported' },
    { value: 'pending', label: 'Pending Review' },
    { value: 'sold', label: 'Sold' },
    { value: 'removed', label: 'Removed' },
  ];

  const formatPrice = (price) => {
    return `Rs ${Number(price || 0).toLocaleString('en-IN')}`;
  };

  const getCategoryColor = (category) => {
    return colors.category[category.toLowerCase()] || colors.primary;
  };

  const handleListingAction = async (listingId, action, listing) => {
    if (action === 'reject' || action === 'remove') {
      setPrompt({ action, listing: listing || listings.find((row) => row.id === listingId) });
      return;
    }
    const title = (listing || listings.find((row) => row.id === listingId))?.title;
    try {
      await api.patch(`/listings/admin/${listingId}/status`, { status: 'active' });
      toast.success(title ? `"${title}" is live in the app` : 'Listing is live in the app', { title: 'Listing approved' });
      fetchListings();
    } catch {
      /* the API layer shows the error */
    }
  };

  const confirmPrompt = async (reason) => {
    const { action, listing } = prompt;
    await api.patch(`/listings/admin/${listing.id}/status`, {
      status: action === 'reject' ? 'rejected' : 'removed',
      ...(reason ? { reason } : {}),
    });
    toast.success(`"${listing.title}" is hidden from buyers.`, {
      title: action === 'reject' ? 'Listing rejected' : 'Listing removed',
    });
    setPrompt(null);
    fetchListings();
  };

  const renderActions = (listing) => (
    <div className="action-buttons">
      <button type="button" className="action-btn view" onClick={() => setSelected(listing)}>View</button>
      {listing.status === 'pending' && (
        <>
          <button className="action-btn approve" onClick={() => handleListingAction(listing.id, 'approve')}>Approve</button>
          <button className="action-btn reject" onClick={() => handleListingAction(listing.id, 'reject', listing)}>Reject</button>
        </>
      )}
      {(listing.status === 'reported' || listing.status === 'active') && (
        <button className="action-btn remove" onClick={() => handleListingAction(listing.id, 'remove', listing)}>Remove</button>
      )}
    </div>
  );

  return (
    <div className="listings-page">
      <div className="filter-bar">
        <div className="filter-group left">
          <div className="search-box">
            <Search className="search-icon" />
            <input
              type="text"
              placeholder="Search listings..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
          </div>
        </div>
        <div className="filter-group right">
          <ViewToggle view={view} onChange={setView} />
          <div className="dropdown-filter">
            <Filter className="filter-icon" />
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              {filterOptions.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <ChevronDown className="chev-icon" />
          </div>
          {(searchTerm || filter !== 'all') && (
            <button className="clear-btn" onClick={() => { setSearchTerm(''); setFilter('all'); }}>
              <X className="item-icon" /> Clear
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="loading">Loading listings...</div>
      ) : listings.length === 0 ? (
        <div className="table-container">
          <div className="empty-state">No listings found</div>
        </div>
      ) : (
        <>
          {view === 'card' ? (
            <div className="card-grid cols-5">
              {listings.map((listing) => (
                <article className="data-card" key={listing.id}>
                  <div className="data-card-media" style={{ position: 'relative' }}>
                    {(() => {
                      const videoUrl = listing.photos.find(isVideoUrl);
                      const coverUrl = listing.photos.find((p) => !isVideoUrl(p));
                      const showVideo = videoUrl && (playingVideoId === listing.id || !coverUrl);
                      if (showVideo) {
                        return (
                          <video
                            src={mediaUrl(videoUrl)}
                            controls
                            playsInline
                            preload="metadata"
                            style={{ width: '100%', height: '100%', objectFit: 'cover', background: '#000' }}
                          />
                        );
                      }
                      if (coverUrl) {
                        return (
                          <>
                            <img src={mediaUrl(coverUrl)} alt={listing.title} loading="lazy" />
                            {videoUrl ? (
                              <button
                                type="button"
                                className="status-badge"
                                onClick={() => setPlayingVideoId(listing.id)}
                                style={{ position: 'absolute', right: 8, bottom: 8, cursor: 'pointer', border: 'none' }}
                              >
                                ▶ Video
                              </button>
                            ) : null}
                          </>
                        );
                      }
                      return <ImageIcon className="item-icon" aria-hidden />;
                    })()}
                  </div>
                  <div className="data-card-body">
                    <div className="data-card-title">{listing.title}</div>
                    <div className="data-card-pricerow">
                      <span className="data-card-price">{formatPrice(listing.price)}</span>
                      {getStatusBadge(listing.status)}
                    </div>
                    <div className="data-card-meta">
                      <span>
                        <Tag className="item-icon" aria-hidden /> {listing.category}
                      </span>
                      <span>
                        <Store className="item-icon" aria-hidden />
                        {listing.shop?.name || listing.seller?.name || 'N/A'}
                      </span>
                      <span>
                        <CalendarDays className="item-icon" aria-hidden />
                        {new Date(listing.postDate).toLocaleDateString()}
                      </span>
                      {listing.location ? (
                        <span>{listing.location}</span>
                      ) : null}
                    </div>
                    {listing.moderationReason ? (
                      <div className="data-card-sub">Hold: {listing.moderationReason}</div>
                    ) : null}
                    {listing.matchedKeywords?.length ? (
                      <div className="data-card-sub">
                        Keywords: {listing.matchedKeywords.join(', ')}
                      </div>
                    ) : null}
                    <div className="data-card-actions">{renderActions(listing)}</div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Listing Title</th>
                    <th>Post Date</th>
                    <th>Seller/Shop</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {listings.map((listing) => (
                    <tr key={listing.id}>
                      <td>
                        <div className="listing-title-cell">
                          <div className="listing-title">{listing.title}</div>
                          <div className="listing-id">#{listing.id}</div>
                          {listing.moderationReason ? (
                            <div className="user-email" style={{ marginTop: 4 }}>
                              Hold: {listing.moderationReason}
                            </div>
                          ) : null}
                          {listing.matchedKeywords?.length ? (
                            <div className="user-email">
                              Keywords: {listing.matchedKeywords.join(', ')}
                            </div>
                          ) : null}
                        </div>
                      </td>
                      <td>{new Date(listing.postDate).toLocaleDateString()}</td>
                      <td>
                        <div className="seller-cell">
                          <div className="seller-name">{listing.seller?.name || 'N/A'}</div>
                          {listing.shop && (
                            <div className="shop-badge">
                              <Store className="item-icon" aria-hidden /> {listing.shop.name}
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        <span
                          className="category-badge"
                          style={{ backgroundColor: `${getCategoryColor(listing.category)}15`, color: getCategoryColor(listing.category) }}
                        >
                          {listing.category}
                        </span>
                      </td>
                      <td className="price-cell">{formatPrice(listing.price)}</td>
                      <td>{getStatusBadge(listing.status)}</td>
                      <td>{renderActions(listing)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <InfiniteLoader
            shown={listings.length}
            total={total}
            hasMore={hasMore}
            loading={loadingMore}
            onLoadMore={loadMore}
            label="listings"
          />
        </>
      )}
      {prompt ? (
        <PromptModal
          icon={prompt.action === 'reject' ? Ban : Trash2}
          danger
          title={`${prompt.action === 'reject' ? 'Reject' : 'Remove'} "${prompt.listing?.title || 'listing'}"`}
          subtitle={prompt.action === 'reject'
            ? 'The listing is taken down and the seller gets a notification with your reason.'
            : 'The listing is hidden from buyers. Leave the reason empty to use "Removed by admin".'}
          field={{
            label: 'Reason (the seller will see this)',
            initial: heldReason(prompt.listing),
            presets: LISTING_REJECT_REASONS,
            multiline: true,
            required: prompt.action === 'reject',
          }}
          confirmLabel={prompt.action === 'reject' ? 'Reject listing' : 'Remove listing'}
          onConfirm={confirmPrompt}
          onClose={() => setPrompt(null)}
        />
      ) : null}
      <RecordModal
        title={selected?.title}
        onClose={() => setSelected(null)}
        rows={selected ? [
          ['Seller', selected.seller?.name],
          ['Type', selected.seller?.type],
          ['Shop', selected.shop?.name],
          ['Category', selected.category],
          ['Price', formatPrice(selected.price)],
          ['Location', selected.location],
          ['Status', selected.status],
          ['Reports', String(selected.reportsCount || 0)],
          ['Moderation', selected.moderationReason],
        ] : null}
      />
    </div>
  );
};

export default Listings;