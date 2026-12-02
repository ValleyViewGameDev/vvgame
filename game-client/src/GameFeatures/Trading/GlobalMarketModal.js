import React, { useState, useEffect } from 'react';
import AvatarFace from '../../Avatar/AvatarFace';
import { getPlayerQuantity } from '../../Utils/InventoryManagement';
import Modal from '../../UI/Modals/Modal';
import ResourceIcon from '../../UI/Icons/ResourceIcon';
import TransactionButton from '../../UI/Buttons/TransactionButton';
import axios from 'axios';
import API_BASE from '../../config';
import { useStrings } from '../../UI/StringsContext';
import { getLocalizedString } from '../../Utils/stringLookup';
import '../../UI/Buttons/SharedButtons.css';
import './GlobalMarketModal.css';
import { loadMasterResources } from '../../Utils/TuningManager';

/**
 * Global Market Modal - Shows all players in settlement with items for sale
 * Displays one user per row with their tradestall slots and buy buttons
 */
function GlobalMarketModal({
  isOpen,
  onClose,
  currentPlayer,
  onBuyItem,
  onFulfillRequest,
  masterResources,
  globalTuning
}) {
  const strings = useStrings();
  const [settlementPlayers, setSettlementPlayers] = useState([]);
  const [playerTradeStalls, setPlayerTradeStalls] = useState({});
  const [playerTradeRequests, setPlayerTradeRequests] = useState({});
  const [resourceData, setResourceData] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('buy'); // 'buy' or 'sell'

  // Fetch every seller and requester in the game when the modal opens: one call that carries the
  // stalls and requests (/api/global-market, every settlement since 2026-12-02).
  useEffect(() => {
    if (!isOpen) return;

    const fetchGlobalMarketData = async () => {
      setIsLoading(true);
      try {
        const [marketResponse, resourcesData] = await Promise.all([
          axios.get(`${API_BASE}/api/global-market`),
          loadMasterResources(), // cached at boot: no round trip
        ]);
        const players = marketResponse.data.players || [];
        setResourceData(resourcesData);
        setSettlementPlayers(players);

        const tradeStallsData = {};
        const tradeRequestsData = {};
        players.forEach((player) => {
          tradeStallsData[player.playerId] = player.tradeStall || [];
          tradeRequestsData[player.playerId] = player.tradeStallRequests || [];
        });
        setPlayerTradeStalls(tradeStallsData);
        setPlayerTradeRequests(tradeRequestsData);
      } catch (error) {
        console.error('Error fetching global market data:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchGlobalMarketData();
  }, [isOpen]);

  // Filter players who have items for sale (excluding current player)
  const getPlayersWithItems = () => {
    return settlementPlayers.filter(player => {
      // Exclude current player from the list
      if (player.playerId === currentPlayer.playerId) {
        return false;
      }

      const stall = playerTradeStalls[player.playerId];
      return stall && stall.some(slot =>
        slot?.resource &&
        slot?.amount > 0 &&
        !slot?.boughtBy // Not sold - that's all we need to check
      );
    }).sort((a, b) => {
      // Sort by username alphabetically
      return a.username.localeCompare(b.username);
    });
  };

  // Filter players who have active requests (excluding current player)
  const getPlayersWithRequests = () => {
    console.log('[Global Market] Filtering players with requests...');
    console.log('[Global Market] Settlement players:', settlementPlayers);
    console.log('[Global Market] Player trade requests state:', playerTradeRequests);
    console.log('[Global Market] Current player ID:', currentPlayer.playerId);

    const filtered = settlementPlayers.filter(player => {
      // Exclude current player from the list
      if (player.playerId === currentPlayer.playerId) {
        console.log(`[Global Market] Excluding current player: ${player.username}`);
        return false;
      }

      const requests = playerTradeRequests[player.playerId];
      console.log(`[Global Market] Player ${player.username} (${player.playerId}) requests:`, requests);

      if (!requests) {
        console.log(`[Global Market]   -> No requests found`);
        return false;
      }

      const hasActive = requests.some(slot => {
        const isActive = slot?.resource && slot?.amount > 0 && slot?.moneyCommitted > 0;
        if (slot?.resource) {
          console.log(`[Global Market]   -> Slot:`, slot, `Active: ${isActive}`);
        }
        return isActive;
      });

      console.log(`[Global Market]   -> Has active requests: ${hasActive}`);
      return hasActive;
    });

    console.log('[Global Market] Filtered players with requests:', filtered);

    return filtered.sort((a, b) => {
      // Sort by username alphabetically
      return a.username.localeCompare(b.username);
    });
  };


  // Handle buying an item - delegates to parent component
  const handleBuyItem = async (playerId, slotIndex, transactionId, transactionKey) => {
    try {
      await onBuyItem(playerId, slotIndex, transactionId, transactionKey);

      // Refresh the trade stall data for this player after purchase
      const response = await axios.get(`${API_BASE}/api/player-trade-stall`, {
        params: { playerId },
      });

      setPlayerTradeStalls(prev => ({
        ...prev,
        [playerId]: response.data.tradeStall || []
      }));
    } catch (error) {
      console.error('Error in global market buy:', error);
    }
  };

  // Handle fulfilling a request (selling to a player's request)
  const handleFulfillRequest = async (playerId, slotIndex, transactionId, transactionKey) => {
    try {
      await onFulfillRequest(playerId, slotIndex, transactionId, transactionKey);

      // Refresh the trade requests data for this player after fulfillment
      const requestsResponse = await axios.get(`${API_BASE}/api/player-trade-stall-requests`, {
        params: { playerId },
      });

      setPlayerTradeRequests(prev => ({
        ...prev,
        [playerId]: requestsResponse.data.tradeStallRequests || []
      }));
    } catch (error) {
      console.error('Error fulfilling request:', error);
    }
  };

  if (!isOpen) return null;

  const playersWithItems = getPlayersWithItems();
  const playersWithRequests = getPlayersWithRequests();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={strings[362] || "Global Market"}
      size="large"
      className="global-market-modal"
    >
      <div className="global-market-content">
        {/* TAB NAVIGATION */}
        <div className="tab-navigation">
          <button
            className={`tab-button ${activeTab === 'buy' ? 'active' : ''}`}
            onClick={() => setActiveTab('buy')}
          >
            Buy
          </button>
          <button
            className={`tab-button ${activeTab === 'sell' ? 'active' : ''}`}
            onClick={() => setActiveTab('sell')}
          >
            Sell (Player Requests)
          </button>
        </div>

        {isLoading ? (
          <div className="loading-container">
            <div className="loading-text">{strings[98] || "Loading..."}</div>
          </div>
        ) : activeTab === 'buy' ? (
          playersWithItems.length === 0 ? (
            <div className="no-items-container">
              <div className="no-items-text">{strings[363] || "No items currently available for purchase"}</div>
            </div>
          ) : (
          <div className="players-list">
            {playersWithItems.map(player => {
              const stall = playerTradeStalls[player.playerId] || [];
              const availableSlots = stall.filter(slot => 
                slot?.resource && 
                slot?.amount > 0 && 
                !slot?.boughtBy // Show all unsold items, regardless of timer
              );

              return (
                <div key={player.playerId} className="player-row">
                  <div className="player-info">
                    <div className="player-username">
                      <AvatarFace avatar={player.avatar} size={22} />
                      {player.username}
                    </div>
                    <div className="player-items-count">
                      {availableSlots.length} {strings[364] || "items available"}
                    </div>
                  </div>
                  
                  <div className="player-slots">
                    {availableSlots.map((slot, slotIndex) => {
                      // Find the actual slot index in the full stall
                      const actualSlotIndex = stall.findIndex(s => s === slot);
                      const totalCost = slot.amount * slot.price;
                      
                      return (
                        <div key={actualSlotIndex} className="slot-item">
                          <div className="slot-info">
                            <div className="slot-item-name">
                              {slot.amount}x <ResourceIcon type={slot.resource} masterResources={resourceData} /> {getLocalizedString(slot.resource, strings)}
                            </div>
                          </div>
                          
                          <div className="slot-button">
                            <div className="shared-buttons">
                              <TransactionButton
                                className="btn-basic btn-success"
                                transactionKey={`global-market-buy-${player.playerId}-${actualSlotIndex}`}
                                onAction={(transactionId, transactionKey) => 
                                  handleBuyItem(player.playerId, actualSlotIndex, transactionId, transactionKey)
                                }
                              >
                                {strings[365] || "Buy"} <ResourceIcon type="Money" masterResources={resourceData} />{totalCost.toLocaleString()}
                              </TransactionButton>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          )
        ) : (
          // SELL TAB - Player Requests
          playersWithRequests.length === 0 ? (
            <div className="no-items-container">
              <div className="no-items-text">No player requests currently available</div>
            </div>
          ) : (
          <div className="players-list">
            {playersWithRequests.map(player => {
              const requests = playerTradeRequests[player.playerId] || [];
              const activeRequests = requests.filter(slot =>
                slot?.resource &&
                slot?.amount > 0 &&
                slot?.moneyCommitted > 0
              );

              return (
                <div key={player.playerId} className="player-row">
                  <div className="player-info">
                    <div className="player-username">
                      <AvatarFace avatar={player.avatar} size={22} />
                      {player.username}
                    </div>
                    <div className="player-items-count">
                      {activeRequests.length} {strings[364] || "requests available"}
                    </div>
                  </div>

                  <div className="player-slots">
                    {activeRequests.map((slot) => {
                      // Find the actual slot index in the full requests array
                      const actualSlotIndex = requests.findIndex(s => s === slot);

                      // Check if current player has enough of this resource (backpack + warehouse)
                      const playerHasAmount = getPlayerQuantity(slot.resource, currentPlayer.inventory, currentPlayer.backpack);
                      const canFulfill = playerHasAmount >= slot.amount;

                      return (
                        <div
                          key={actualSlotIndex}
                          className={`slot-item ${!canFulfill ? 'unfulfillable' : ''}`}
                        >
                          <div className="slot-info">
                            <div className="slot-item-name">
                              {slot.amount}x <ResourceIcon type={slot.resource} masterResources={resourceData} /> {getLocalizedString(slot.resource, strings)}
                            </div>
                          </div>

                          <div className="slot-button">
                            <div className="shared-buttons">
                              <TransactionButton
                                className="btn-basic btn-success"
                                transactionKey={`fulfill-request-${player.playerId}-${actualSlotIndex}`}
                                onAction={(transactionId, transactionKey) =>
                                  handleFulfillRequest(player.playerId, actualSlotIndex, transactionId, transactionKey)
                                }
                                disabled={!canFulfill}
                              >
                                {strings[167] || "Sell"} <ResourceIcon type="Money" masterResources={resourceData} />{slot.moneyCommitted.toLocaleString()}
                              </TransactionButton>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          )
        )}
      </div>

      <div className="global-market-footer">
        <div className="shared-buttons">
          <button 
            onClick={onClose}
            className="btn-basic btn-neutral"
          >
            {strings[366] || "Close"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default GlobalMarketModal;